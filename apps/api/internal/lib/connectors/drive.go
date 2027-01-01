package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"

	"github.com/minio/minio-go/v7"
)

var (
	ErrMissing   = errors.New("file or folder not found")
	ErrDenied    = errors.New("provider denied access")
	ErrCollision = errors.New("name already exists or is ambiguous")
	// Only a leaf conflict before any upload bytes are read is retryable.
	ErrReplaceable = fmt.Errorf("existing file: %w", errUploadName)
	errUploadName  = fmt.Errorf("upload name occupied: %w", ErrCollision)
	ErrInvalidPath = errors.New("invalid file or folder path")
)

const folderMime = "application/vnd.google-apps.folder"

// DriveOperation uses account-relative paths. An empty destination folder means root.
type DriveOperation struct {
	ReadPath                                  string
	Range                                     string
	Thumbnail, Replace                        bool
	ID, Action, Key, Destination, ContentType string
	Body                                      io.Reader
	UploadProgress                            func()
	Size                                      int64
}

type DriveEditor interface {
	Drive(context.Context, DriveOperation) (io.ReadCloser, Object, error)
}

func (c *gdriveConnector) Drive(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	// Serialize name checks and writes per account. Resolve from the configured
	// root afresh, since external edits can invalidate any cached ancestor.

	if op.ReadPath != "" && op.Action != "download" {
		return nil, Object{}, ErrDenied
	}
	fresh := &gdriveConnector{rootFolder: c.rootFolder, tokenSrc: c.tokenSrc, paths: map[string]driveFile{}}
	if op.Action == "download" {
		client, err := fresh.client(ctx)
		if err != nil {
			return nil, Object{}, err
		}
		var f driveFile
		var ok bool
		if op.ReadPath != "" {
			f, _, err = fresh.walkReadPath(ctx, client, op.ReadPath)
			ok = op.ID != "" && f.MimeType != folderMime
		} else {
			f, ok, err = fresh.resolveDownload(ctx, client, op.Key, op.ID)
		}
		if err != nil {
			return nil, Object{}, err
		}
		if !ok || op.ID != "" && op.ID != f.ID {
			return nil, Object{}, ErrMissing
		}
		if f.Capabilities.CanDownload != nil && !*f.Capabilities.CanDownload {
			return nil, Object{}, ErrDenied
		}
		if op.Thumbnail {
			return fresh.thumbnail(ctx, client, f)
		}
		if op.Range != "" {
			return fresh.mediaRange(ctx, client, op, f)
		}
		if strings.HasPrefix(f.MimeType, "application/vnd.google-apps.") {
			switch strings.TrimPrefix(f.MimeType, "application/vnd.google-apps.") {
			case "document", "spreadsheet", "presentation", "drawing":
				f.Size = -1
				return fresh.download(ctx, client, op.Key+".pdf", f, "/export?mimeType=application%2Fpdf")
			default:
				return nil, Object{}, ErrNotSupported
			}
		}
		return fresh.download(ctx, client, op.Key, f, "?alt=media")
	}
	// Reserve upload names while bytes are in flight. Other mutations
	// remain serialized and cannot move an ancestor or claim the same name.
	c.edit.Lock()
	target := op.Key
	switch op.Action {
	case "rename":
		target = path.Join(pathDir(op.Key), op.Destination)
	case "move":
		target = path.Join(op.Destination, baseName(op.Key))
	}
	for key := range c.uploads {
		if key == op.Key || key == target || strings.HasPrefix(key, op.Key+"/") {
			c.edit.Unlock()
			if op.Action == "upload" {
				return nil, Object{}, errUploadName
			}
			return nil, Object{}, ErrCollision
		}
	}
	if op.Action == "upload" {
		if c.uploads == nil {
			c.uploads = make(map[string]driveReservation)
		}
		c.uploads[op.Key] = driveReservation{}
		c.edit.Unlock()
		defer func() { c.edit.Lock(); delete(c.uploads, op.Key); c.edit.Unlock() }()
	} else {
		defer c.edit.Unlock()
	}
	var err error
	if op.Action == "restore" {
		err = fresh.restore(ctx, op, c.uploads)
	} else {
		err = fresh.change(ctx, op, c)
	}
	if err == nil {
		c.mu.Lock()
		clear(c.paths)
		c.mu.Unlock()
	}
	return nil, Object{}, err
}

func (c *gdriveConnector) change(ctx context.Context, op DriveOperation, owner *gdriveConnector) error {
	client, err := c.client(ctx)
	if err != nil {
		return err
	}
	folder := func(key string) (string, error) {
		if key == "" {
			return c.rootFolder, nil
		}
		f, ok, err := c.resolve(ctx, client, key)
		if err != nil {
			return "", err
		}
		if !ok || f.MimeType != folderMime {
			return "", ErrMissing
		}
		return f.ID, nil
	}
	parent, err := folder(pathDir(op.Key))
	if err != nil {
		return err
	}
	file, exists, err := c.lookup(ctx, client, op.Key, parent)
	if op.Action == "upload" && err == nil {
		// Publish the exact folder chain from this upload's private lookup
		// cache before streaming. Never use the shared, name-based cache.
		reservation := driveReservation{parent: parent, ids: make(map[string]bool)}
		for _, item := range c.paths {
			reservation.ids[item.ID] = true
		}
		owner.edit.Lock()
		owner.uploads[op.Key] = reservation
		owner.edit.Unlock()
		replaceable := exists && file.ID != "" && file.Name == baseName(op.Key) &&
			(op.ID == "" || op.ID == file.ID) && file.MimeType != "" && !strings.HasPrefix(file.MimeType, "application/vnd.google-apps.")
		if op.Replace {
			if !exists {
				return ErrMissing
			}
			if !replaceable {
				return ErrCollision
			}
			return c.replaceMedia(ctx, client, file.ID, op)
		}
		if replaceable {
			return ErrReplaceable
		}
	}
	if op.Action == "upload" && (exists || errors.Is(err, ErrCollision)) {
		return errUploadName
	}
	if err != nil {
		return err
	}
	if op.Action == "upload" || op.Action == "folder" {
		if exists {
			return ErrCollision
		}
		if op.Action == "folder" {
			_, err = c.createFolder(ctx, client, parent, baseName(op.Key))
		} else {
			if op.Size > 5<<20 {
				return c.uploadLarge(ctx, client, parent, op)
			}
			_, err = c.upload(ctx, client, op.Key, parent, op.Body, op.Size, op.ContentType)
		}
		return err
	}
	if !exists || op.ID != "" && op.ID != file.ID {
		return ErrMissing
	}
	params := url.Values{}
	patch := map[string]any{}
	switch op.Action {
	case "trash":
		patch["trashed"] = true
	case "rename", "move":
		target := op.Destination
		if op.Action == "rename" {
			target = pathDir(op.Key)
		}
		if target == op.Key || strings.HasPrefix(target, op.Key+"/") {
			return ErrInvalidPath
		}
		next, err := folder(target)
		if err != nil {
			return err
		}
		name := baseName(op.Key)
		if op.Action == "rename" {
			name = op.Destination
			patch["name"] = name
		} else {
			params.Set("addParents", next)
			params.Set("removeParents", parent)
		}
		key := name
		if target != "" {
			key = target + "/" + name
		}
		if _, found, err := c.lookup(ctx, client, key, next); err != nil {
			return err
		} else if found {
			return ErrCollision
		}
	default:
		return ErrNotSupported
	}
	return c.patchDrive(ctx, client, file.ID, op.Action, params, patch)
}

func (c *gdriveConnector) patchDrive(ctx context.Context, client *http.Client, id, action string, params url.Values, patch map[string]any) error {
	data, _ := json.Marshal(patch)
	req, err := http.NewRequestWithContext(ctx, http.MethodPatch, driveAPI+"/files/"+url.PathEscape(id)+"?"+params.Encode(), bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return c.driveError(resp, action)
	}
	return nil
}

func (c *s3Connector) Drive(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	var err error
	var obj Object
	var body io.ReadCloser
	switch op.Action {
	case "upload", "folder":
		if op.Replace {
			return nil, Object{}, ErrCollision
		}
		if dir := pathDir(op.Key); dir != "" {
			page, e := c.ListObjects(ctx, dir+"/", "", "", 1)
			if e != nil {
				if c.b2Drive != nil {
					return nil, Object{}, b2Failure("folder", e)
				}
				return nil, Object{}, e
			}
			if len(page.Objects) == 0 && len(page.CommonPrefixes) == 0 {
				return nil, Object{}, ErrMissing
			}
		}
		if op.Action == "folder" {
			// Both upload routes require a visible parent prefix, even for the first file.
			if err := c.driveNameAvailable(ctx, op.Key); err != nil {
				return nil, Object{}, err
			}
			op.Key += "/"
			page, err := c.ListObjects(ctx, op.Key, "", "", 1)
			if err != nil {
				return nil, Object{}, err
			}
			if len(page.Objects) > 0 || len(page.CommonPrefixes) > 0 {
				return nil, Object{}, nil
			}
			op.Body, op.Size, op.ContentType = strings.NewReader(""), 0, FolderType
		}
		if c.b2Drive != nil {
			return nil, Object{}, c.uploadB2(ctx, op)
		}
		opts := minio.PutObjectOptions{ContentType: op.ContentType}
		opts.SetMatchETagExcept("*")
		_, err = c.core.PutObject(ctx, c.bucket, c.fullKey(op.Key), op.Body, op.Size, "", "", opts)
	case "download":
		if op.Range != "" {
			return c.mediaRange(ctx, op)
		}
		body, obj, err = c.GetObject(ctx, op.Key)
	case "delete":
		if _, err = c.StatObject(ctx, op.Key); err == nil {
			err = c.DeleteObject(ctx, op.Key)
		}
	default:
		err = ErrNotSupported
	}
	switch minio.ToErrorResponse(err).StatusCode {
	case 404:
		err = ErrMissing
	case 409, 412:
		err = ErrCollision
	case 403:
		err = ErrDenied
	}
	return body, obj, err
}

func (c *smbConnector) Drive(ctx context.Context, op DriveOperation) (io.ReadCloser, Object, error) {
	if op.Action == "download" {
		if op.Range != "" {
			return c.mediaRange(ctx, op)
		}
		return c.GetObject(ctx, op.Key)
	}
	if op.Action == "restore" {
		return nil, Object{}, ErrNotSupported
	}
	if op.Replace {
		return nil, Object{}, ErrCollision
	}
	path, err := c.fullKey(op.Key)
	if err != nil {
		return nil, Object{}, ErrInvalidPath
	}
	m, err := c.dial(ctx)
	if err != nil {
		return nil, Object{}, err
	}
	defer m.close()
	switch op.Action {
	case "upload":
		f, e := m.share.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0644)
		if errors.Is(e, os.ErrExist) {
			return nil, Object{}, errUploadName
		}
		if e != nil {
			err = e
			break
		}
		_, err = io.CopyN(f, op.Body, op.Size)
		err = errors.Join(err, f.Close())
		if err != nil {
			_ = m.share.Remove(path)
		}
	case "folder":
		err = m.share.Mkdir(path, 0755)
	case "delete":
		info, e := m.share.Stat(path)
		if e != nil {
			err = e
		} else if info.IsDir() {
			err = ErrNotSupported
		} else {
			err = m.share.Remove(path)
		}
	default:
		err = ErrNotSupported
	}
	return nil, Object{}, err
}

// Initiate a resumable session and stream the full body in one PUT.
func (c *gdriveConnector) uploadLarge(ctx context.Context, client *http.Client, parent string, op DriveOperation) error {
	meta, _ := json.Marshal(map[string]any{"name": baseName(op.Key), "parents": []string{parent}})
	return c.resumable(ctx, client, http.MethodPost, "", meta, op)
}

func (c *gdriveConnector) resumable(ctx context.Context, client *http.Client, method, suffix string, meta []byte, op DriveOperation) error {
	req, err := http.NewRequestWithContext(ctx, method, "https://www.googleapis.com/upload/drive/v3/files"+suffix+"?uploadType=resumable", bytes.NewReader(meta))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Upload-Content-Type", op.ContentType)
	req.Header.Set("X-Upload-Content-Length", strconv.FormatInt(op.Size, 10))
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return c.driveError(resp, "start upload")
	}
	location, err := resp.Location()
	if err != nil || location.Scheme != "https" || location.Host != "www.googleapis.com" {
		return errors.New("unexpected Drive upload URL")
	}
	put, err := http.NewRequestWithContext(ctx, http.MethodPut, location.String(), op.Body)
	if err != nil {
		return err
	}
	put.ContentLength = op.Size
	put.Header.Set("Content-Type", op.ContentType)
	result, err := client.Do(put)
	if err != nil {
		return err
	}
	defer result.Body.Close()
	if result.StatusCode >= 300 {
		return c.driveError(result, "upload")
	}
	return nil
}

// Update the verified object in place. Never remove the old file first.
func (c *gdriveConnector) replaceMedia(ctx context.Context, client *http.Client, id string, op DriveOperation) error {
	suffix := "/" + url.PathEscape(id)
	if op.Size > 5<<20 {
		return c.resumable(ctx, client, http.MethodPatch, suffix, []byte("{}"), op)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPatch, "https://www.googleapis.com/upload/drive/v3/files"+suffix+"?uploadType=media", op.Body)
	if err != nil {
		return err
	}
	req.ContentLength = op.Size
	req.Header.Set("Content-Type", op.ContentType)
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return c.driveError(resp, "replace")
	}
	return nil
}

func (c *gdriveConnector) restore(ctx context.Context, op DriveOperation, uploads map[string]driveReservation) error {
	if op.ID == "" || op.ID == "." || op.ID == ".." || strings.Contains(op.ID, "/") {
		return ErrMissing
	}
	client, err := c.client(ctx)
	if err != nil {
		return err
	}
	read := func(id string) (driveFile, error) {
		var f driveFile
		err := c.readMetadata(ctx, client, id, url.Values{"fields": {"id,name,mimeType,parents,trashed"}}, &f)
		return f, err
	}
	file, err := read(op.ID)
	if err != nil || file.ID != op.ID || !file.Trashed || file.Name != op.Key {
		return ErrMissing
	}
	root, err := c.metadataRoot(ctx, client)
	if err != nil || file.ID == root {
		return ErrMissing
	}
	prefix, ok, err := metadataPrefix(file, root, read)
	if err != nil || !ok {
		return ErrMissing
	}
	key := prefix + file.Name
	if _, busy := uploads[key]; busy {
		return ErrCollision
	}
	if _, found, err := c.lookup(ctx, client, key, file.Parents[0]); err != nil {
		return err
	} else if found {
		return ErrCollision
	}
	return c.patchDrive(ctx, client, file.ID, "restore", nil, map[string]any{"trashed": false})
}
