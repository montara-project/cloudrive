package connectors

import (
	"encoding/hex"
	"errors"
	"net/url"
	"strings"
)

type revision704 struct {
	ID       string `json:"id"`
	Modified string `json:"modifiedTime"`
	Pinned   bool   `json:"keepForever"`
	Size     int64  `json:"size,string"`
	Checksum string `json:"md5Checksum,omitempty"`
	Mime     string `json:"mimeType"`
}

const revisionFields704 = "id,modifiedTime,keepForever,size,md5Checksum,mimeType"

func (s *toolSession) revisions(f toolFile, token string) (any, error) {
	if !f.Caps.Read || f.Mime == folderMime {
		return nil, ErrDenied
	}
	var page struct {
		Revisions []revision704 `json:"revisions"`
		Next      string        `json:"nextPageToken"`
	}
	params := url.Values{"pageSize": {"50"}, "fields": {"nextPageToken,revisions(" + revisionFields704 + ")"}}
	if token != "" {
		params.Set("pageToken", token)
	}
	err := s.read("/files/"+f.ID+"/revisions", params, &page)
	return page, err
}

// Bound the aggregate size of in-memory media during restores.
var restoreSlots704 = make(chan struct{}, 3)

func strongTag704(tag string) bool {
	return len(tag) > 2 && strings.HasPrefix(tag, "\"") && strings.HasSuffix(tag, "\"")
}

func writable704(f toolFile, q Tools704Request) bool {
	allowed := q.Copy && f.Caps.Copy || !q.Copy && q.Risk && f.Caps.Write && strongTag704(f.etag)
	return allowed && f.Caps.Read && f.Caps.Download && len(f.Parents) == 1 &&
		f.Parents[0] == q.Parent && !strings.HasPrefix(f.Mime, native704) &&
		f.Name == q.Confirm && q.Confirm != "" && f.Head == q.Head && q.Head != "" && q.Revision != q.Head && toolID.MatchString(q.Revision)
}

// Restore creates a copy or adds a new head without deleting any revision. Google only serves
// pinned media. Pinning costs quota and is separately acknowledged by the user.
func (s *toolSession) restore(f toolFile, q Tools704Request) (result any, err error) {
	if !writable704(f, q) {
		return nil, ErrToolsChanged
	}
	path := "/files/" + f.ID + "/revisions/" + q.Revision
	rev := revision704{Size: -1}
	if err = s.read(path, url.Values{"fields": {revisionFields704}}, &rev); err != nil {
		return nil, err
	}
	if rev.ID != q.Revision || rev.Mime != f.Mime || rev.Checksum == "" || rev.Size < 0 {
		return nil, ErrToolsChanged
	}
	if digest, e := hex.DecodeString(rev.Checksum); e != nil || len(digest) != 16 {
		return nil, ErrToolsChanged
	}
	if err = s.checkTarget(f, q, false); err != nil {
		return nil, err
	}
	if !rev.Pinned {
		if !q.Pin || !f.Caps.Write {
			return nil, ErrDenied
		}
		var pin revision704
		_, err = s.request("PATCH", driveAPI+path+"?fields=id,keepForever", []byte(`{"keepForever":true}`), "application/json", "", &pin, 4096)
		if err != nil {
			return nil, err
		}
		if pin.ID != rev.ID || !pin.Pinned {
			return nil, ErrToolsChanged
		}
		defer func() {
			if err != nil {
				err = ErrToolsPinned
			}
		}()
	}
	return s.stream704(f, q, rev, path)
}

var ErrStream704 = errors.New("could not verify restored version")

func (s *toolSession) checkTarget(original toolFile, q Tools704Request, commit bool) error {
	if err := s.ctx.Err(); err != nil {
		return err
	}
	s.folders = map[string]bool{}
	s.remaining = 60
	root, err := s.get(s.root)
	if err != nil {
		return err
	}
	if root.Mime != folderMime || !root.Caps.List {
		return ErrDenied
	}
	current, err := s.scoped(original.ID)
	if err != nil {
		return err
	}
	if !writable704(current, q) || current.Mime != original.Mime || (!q.Copy && commit && current.etag != original.etag) {
		return ErrToolsChanged
	}
	if q.Copy {
		parent, e := s.get(q.Parent)
		if e != nil || parent.Mime != folderMime || !parent.Caps.Add {
			return ErrDenied
		}
	}
	if q.Authorize != nil {
		return q.Authorize(s.ctx)
	}
	return nil
}
