package connectors

import (
	"crypto/md5"
	"encoding/hex"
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
const restoreLimit704 = 32 << 20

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
	return f.Caps.Read && f.Caps.Write && f.Caps.Download && !strings.HasPrefix(f.Mime, native704) &&
		f.Name == q.Confirm && q.Confirm != "" && f.Head == q.Head && q.Head != "" && q.Revision != q.Head && toolID.MatchString(q.Revision) && strongTag704(f.etag)
}

// Restore adds a new head without deleting any revision. Google only serves
// pinned media. Pinning costs quota and is separately acknowledged by the user.
func (s *toolSession) restore(f toolFile, q Tools704Request) (result any, err error) {
	if !writable704(f, q) {
		return nil, ErrToolsChanged
	}
	path := "/files/" + f.ID + "/revisions/" + q.Revision
	var rev revision704
	if err = s.read(path, url.Values{"fields": {revisionFields704}}, &rev); err != nil {
		return nil, err
	}
	if rev.ID != q.Revision || rev.Mime != f.Mime || rev.Checksum == "" || rev.Size < 0 {
		return nil, ErrToolsChanged
	}
	if rev.Size > restoreLimit704 {
		return nil, ErrToolsLimit
	}
	if !rev.Pinned {
		if !q.Pin {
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
	var data []byte
	_, err = s.request("GET", driveAPI+path+"?alt=media", nil, "", "", &data, restoreLimit704)
	if err != nil {
		return nil, err
	}
	// Compare the provider's own blob checksum and byte count before upload.
	sum := md5.Sum(data)
	if int64(len(data)) != rev.Size || hex.EncodeToString(sum[:]) != rev.Checksum {
		return nil, ErrToolsChanged
	}
	s.folders = map[string]bool{}
	current, err := s.scoped(f.ID)
	if err != nil {
		return nil, err
	}
	if !writable704(current, q) || current.Mime != rev.Mime || current.Parents[0] != f.Parents[0] {
		return nil, ErrToolsChanged
	}
	var updated struct{ ID, HeadRevisionID, Md5Checksum string }
	_, err = s.request("PATCH", "https://www.googleapis.com/upload/drive/v3/files/"+f.ID+"?uploadType=media&fields=id,headRevisionId,md5Checksum", data, f.Mime, current.etag, &updated, 4096)
	if err != nil {
		return nil, err
	}
	if updated.ID != f.ID || updated.HeadRevisionID == "" || updated.HeadRevisionID == q.Head || updated.Md5Checksum != rev.Checksum {
		return nil, ErrToolsChanged
	}
	return map[string]string{"headRevisionId": updated.HeadRevisionID}, nil
}
