package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strings"
)

// A zero reservation protects the requested path while Google resolves it.
// After lookup, IDs disambiguate equal names and follow externally renamed folders.
type driveReservation struct {
	parent string
	ids    map[string]bool
}

// Caller holds edit. Only an affected source or the exact destination name
// (including an ancestor of the pending file) overlaps the upload.
func (s *files701Session) reserved(key, parent, source string) bool {
	for upload, r := range s.uploads {
		if r.parent == "" {
			if upload == key || strings.HasPrefix(upload, key+"/") {
				return true
			}
			continue
		}
		if source != "" && r.ids[source] {
			return true
		}
		p := r.parent
		if p == "root" {
			p = s.root.ID
		}
		if p == parent && baseName(upload) == baseName(key) {
			return true
		}
	}
	return false
}

var ErrPartial701 = errors.New("copy may be incomplete")

func (c *gdriveConnector) Change701(ctx context.Context, settings json.RawMessage, op File701Change) error {
	c.edit.Lock()
	defer c.edit.Unlock()
	defer func() { c.mu.Lock(); clear(c.paths); c.mu.Unlock() }()
	legacy := settings == nil
	if legacy {
		settings, _ = json.Marshal(map[string]string{"root_folder_id": c.rootFolder})
	}
	s, err := c.files701(ctx, settings)
	if err != nil {
		return err
	}
	trash := op.Action == "restore" || op.Action == "delete"
	f, key, _, err := s.path(op.ID, trash)
	if err != nil {
		return err
	}
	legacyRestore := legacy && op.Action == "restore" && op.Key == f.Name && op.Parent == ""
	if f.ID == s.root.ID || (!legacyRestore && key != op.Key) || (op.Parent != "" && op.Parent != f.Parents[0]) {
		return ErrMissing
	}
	if err = refuseBlob(key, op.Name, op.Destination); err != nil {
		return err
	}
	if f.MimeType == folderMime && (op.Action == "trash" || op.Action == "delete") {
		if err = c.refuseBlobFolder(ctx, s.client, f.ID); err != nil {
			return err
		}
	}
	if op.Action != "star" && op.Action != "unstar" && op.Action != "shortcut" && s.reserved(key, f.Parents[0], f.ID) {
		return ErrCollision
	}
	cap := f.Capabilities
	patch := map[string]any{}
	params := url.Values{}
	switch op.Action {
	case "star", "unstar":
		// Drive has no canStar flag. Verified My Drive membership and
		// files.update enforce the provider's per-user metadata permission.
		patch["starred"] = op.Action == "star"
	case "trash":
		if !cap.CanTrash || op.Confirm != f.ID {
			return ErrDenied
		}
		patch["trashed"] = true
	case "delete":
		if !cap.CanDelete || !f.OwnedByMe || op.Confirm != f.ID {
			return ErrDenied
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodDelete, driveAPI+"/files/"+f.ID, nil)
		if err != nil {
			return err
		}
		res, err := s.client.Do(req)
		if err != nil {
			return err
		}
		defer res.Body.Close()
		if res.StatusCode >= 300 {
			return c.driveError(res, "delete")
		}
		return nil
	case "restore", "rename":
		name := f.Name
		if op.Action == "restore" {
			if !cap.CanUntrash {
				return ErrDenied
			}
			patch["trashed"] = false
		} else {
			if !cap.CanRename {
				return ErrDenied
			}
			name = op.Name
			patch["name"] = name
		}
		if _, err = s.available(f.Parents[0], pathDir(key), name, false); err != nil {
			return err
		}
	case "move", "copy", "duplicate", "shortcut":
		if op.Action == "duplicate" {
			op.Folder = f.Parents[0]
			op.Destination = pathDir(key)
		}
		dst, ids, err := s.folder(op.Folder, op.Destination)
		if err != nil {
			return err
		}
		if !dst.Capabilities.CanAddChildren {
			return ErrDenied
		}
		if slices.Contains(ids, f.ID) {
			return ErrInvalidPath
		}
		if op.Action != "move" {
			seen := map[string]bool{}
			return s.copyItem(f, dst.ID, op.Destination, op.Action, seen)
		}
		if f.MimeType == shortcutMime {
			target, _, _, err := s.path(f.ShortcutDetails.TargetID, false)
			if err != nil || target.ID == s.root.ID || target.MimeType == shortcutMime || slices.Contains(ids, target.ID) {
				return ErrDenied
			}
		}
		if !cap.CanMoveItemWithinDrive || op.Confirm != f.ID {
			return ErrDenied
		}
		if _, err = s.available(dst.ID, op.Destination, f.Name, false); err != nil {
			return err
		}
		params.Set("addParents", dst.ID)
		params.Set("removeParents", f.Parents[0])
	default:
		return ErrNotSupported
	}
	return c.patchDrive(ctx, s.client, f.ID, op.Action, params, patch)
}

func (s *files701Session) available(parent, prefix, name string, allowSuffix bool) (string, error) {
	if !file701Name(name) {
		return "", ErrInvalidPath
	}
	fresh := gdriveConnector{paths: map[string]driveFile{}}
	candidate := name
	for i := 2; i <= 102; i++ {
		_, found, err := fresh.lookup(s.ctx, s.client, candidate, parent)
		if err != nil && !errors.Is(err, ErrAmbiguousPath) {
			return "", err
		}
		if !found && err == nil && !s.reserved(path.Join(prefix, candidate), parent, "") {
			return candidate, nil
		}
		if !allowSuffix {
			break
		}
		candidate = fmt.Sprintf("%s (%d)", name, i)
	}
	return "", ErrCollision
}

func (s *files701Session) copyItem(f file701, parent, prefix, action string, seen map[string]bool) error {
	if seen[f.ID] || len(seen) >= 1000 {
		return ErrInvalidPath
	}
	seen[f.ID] = true
	name := f.Name
	if action == "duplicate" || action == "copy" && parent == f.Parents[0] {
		name = "Copy of " + name
	}
	if action == "shortcut" {
		name += " (shortcut)"
	}
	name, err := s.available(parent, prefix, name, true)
	if err != nil {
		return err
	}
	meta := map[string]any{"parents": []string{parent}, "name": name}
	endpoint := driveAPI + "/files"
	switch {
	case action == "shortcut" || f.MimeType == shortcutMime:
		target := f.ID
		if f.MimeType == shortcutMime {
			if action == "shortcut" {
				return ErrInvalidPath
			}
			if !f.Capabilities.CanCopy {
				return ErrDenied
			}
			target = f.ShortcutDetails.TargetID
			t, _, _, err := s.path(target, false)
			if err != nil || t.MimeType == shortcutMime || t.ID == s.root.ID {
				return ErrDenied
			}
			_, _, ids, err := s.path(parent, false)
			if err != nil || slices.Contains(ids, target) {
				return ErrInvalidPath
			}
		}
		meta["mimeType"] = shortcutMime
		meta["shortcutDetails"] = map[string]string{"targetId": target}
	case f.MimeType == folderMime:
		if !f.Capabilities.CanListChildren {
			return ErrDenied
		}
		created, err := s.createFolder(s.ctx, s.client, parent, name)
		if err != nil {
			return err
		}
		if !googleReadID.MatchString(created.ID) || created.ID == f.ID || created.ID == parent || created.Name != name || created.MimeType != folderMime {
			return ErrPartial701
		}
		if err = s.copyChildren(f.ID, created.ID, parent, seen); err != nil {
			return ErrPartial701
		}
		return nil
	default:
		if !f.Capabilities.CanCopy {
			return ErrDenied
		}
		endpoint += "/" + f.ID + "/copy"
	}
	data, _ := json.Marshal(meta)
	req, err := http.NewRequestWithContext(s.ctx, http.MethodPost, endpoint+"?fields=id", bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return s.driveError(resp, "copy")
	}
	var result struct{ ID string }
	if json.NewDecoder(resp.Body).Decode(&result) != nil || !googleReadID.MatchString(result.ID) || result.ID == f.ID {
		return ErrPartial701
	}
	return nil
}

func (s *files701Session) copyChildren(source, dest, parent string, seen map[string]bool) error {
	tokens := map[string]bool{}
	for token := ""; !tokens[token] && len(tokens) < 100; {
		tokens[token] = true
		page, err := s.children(source, token)
		if err != nil || page.Partial {
			return ErrPartial701
		}
		for _, item := range page.Items {
			f, _, _, err := s.path(item.ID, false)
			if err != nil || f.ID == s.root.ID || f.Parents[0] != source || f.Name != item.Name {
				return ErrMissing
			}
			dst, prefix, ids, err := s.path(dest, false)
			if err != nil || dst.ID == s.root.ID || dst.Parents[0] != parent || !dst.Capabilities.CanAddChildren || slices.Contains(ids, source) || slices.Contains(ids, f.ID) {
				return ErrDenied
			}
			if err = s.copyItem(f, dest, prefix, "copy", seen); err != nil {
				return err
			}
		}
		if page.Next == "" {
			return nil
		}
		token = page.Next
	}
	return ErrPartial701
}
