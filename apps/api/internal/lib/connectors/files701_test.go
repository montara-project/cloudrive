package connectors

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestFiles701(t *testing.T) {
	for _, tc := range []struct {
		action, mode string
		want         error
	}{
		{"rename", "", nil}, {"move", "", nil}, {"star", "", nil}, {"trash", "", nil}, {"restore", "", nil}, {"delete", "", nil}, {"shortcut", "", nil}, {"copy", "", nil}, {"duplicate", "", nil},
		{"copy", "folder", nil}, {"copy", "partial", ErrPartial701}, {"copy", "cycle", ErrInvalidPath}, {"delete", "live", ErrMissing}, {"delete", "outside", ErrMissing}, {"delete", "unconfirmed", ErrDenied}, {"trash", "denied", ErrDenied}, {"move", "collision", ErrCollision}, {"rename", "wrong-parent", ErrMissing}, {"rename", "stale", ErrMissing}, {"rename", "denied", ErrDenied}, {"delete", "root", ErrMissing}, {"copy", "denied", ErrDenied}, {"copy", "wrong-destination", ErrMissing}, {"delete", "shortcut", nil}, {"trash", "shortcut", nil}, {"shortcut", "shortcut", ErrInvalidPath}, {"move", "unconfirmed", ErrDenied}, {"move", "shortcut-cycle", ErrDenied},
	} {
		t.Run(tc.action+"/"+tc.mode, func(t *testing.T) {
			trash := tc.action == "delete" || tc.action == "restore"
			op := File701Change{ID: "leaf", Key: "same/item", Parent: "second", Action: tc.action, Name: "new", Folder: "dest", Destination: "same", Confirm: "leaf"}
			switch tc.mode {
			case "wrong-parent":
				op.Parent = "first"
			case "stale":
				op.Key = "same/old"
			case "root":
				op.ID = "scope"
			case "wrong-destination":
				op.Destination = "other"
			case "unconfirmed":
				op.Confirm = ""
			case "cycle":
				op.Folder = "leaf"
				op.Destination = op.Key
			}
			writes := 0
			ctx, c := metadataTest("scope", func(r *http.Request) (*http.Response, error) {
				id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")
				if id == "first" || id == "target" {
					t.Fatal("followed same-name sibling or target")
				}
				if r.Method == "GET" {
					if r.URL.Path == "/drive/v3/files" {
						q := r.URL.Query().Get("q")
						if q == "'leaf' in parents and trashed = false" {
							if tc.mode == "partial" {
								return driveReply(200, `{"incompleteSearch":true}`)
							}
							return driveReply(200, `{"files":[{"id":"child","name":"inner","parents":["leaf"],"mimeType":"text/plain","trashed":false}]}`)
						}
						if tc.mode == "collision" {
							return driveReply(200, `{"files":[{"id":"existing"}]}`)
						}
						return driveReply(200, `{"files":[]}`)
					}
					f := file701{ID: id, Name: "same", MimeType: folderMime, Parents: []string{"scope"}}
					deleted := false
					f.Trashed = &deleted
					f.Capabilities.CanAddChildren = true
					f.Capabilities.CanListChildren = true
					switch id {
					case "scope":
						f.Parents = nil
					case "dest", "second":
					case "created":
						f.Name = "item"
						f.Parents = []string{"dest"}
					case "child":
						f.Name = "inner"
						f.Parents = []string{"leaf"}
						f.MimeType = "text/plain"
						f.Capabilities.CanCopy = true
					case "leaf":
						f.Name = "item"
						f.Parents = []string{"second"}
						f.MimeType = "text/plain"
						deleted = trash && tc.mode != "live"
						switch tc.mode {
						case "folder", "partial", "cycle":
							f.MimeType = folderMime
						case "outside":
							f.Parents = nil
						case "shortcut-cycle":
							f.MimeType = shortcutMime
							f.ShortcutDetails.TargetID = "dest"
						case "shortcut":
							f.MimeType = shortcutMime
							f.ShortcutDetails.TargetID = "target"
						}
						if tc.mode != "denied" {
							f.OwnedByMe = true
							f.Capabilities.CanCopy = true
							f.Capabilities.CanDelete = true
							f.Capabilities.CanMoveItemWithinDrive = true
							f.Capabilities.CanRename = true
							f.Capabilities.CanTrash = true
							f.Capabilities.CanUntrash = true
						}
					default:
						t.Fatal("unexpected read", id)
					}
					raw, _ := json.Marshal(f)
					return driveReply(200, string(raw))
				}
				writes++
				if tc.want != nil && tc.mode != "partial" {
					t.Fatal("unsafe mutation", r.URL)
				}
				if tc.action == "delete" {
					if id != "leaf" || r.Method != "DELETE" {
						t.Fatal(r.URL)
					}
					return driveReply(204, "")
				}
				data, _ := io.ReadAll(r.Body)
				if tc.action == "copy" || tc.action == "duplicate" || tc.action == "shortcut" {
					if r.Method != "POST" {
						t.Fatal(r.Method)
					}
					if (tc.mode == "folder" || tc.mode == "partial") && writes == 1 {
						if !strings.Contains(string(data), folderMime) {
							t.Fatal(string(data))
						}
						return driveReply(200, `{"id":"created","name":"item","mimeType":"application/vnd.google-apps.folder"}`)
					}
					if tc.action == "shortcut" {
						if !strings.Contains(string(data), `"targetId":"leaf"`) {
							t.Fatal(string(data))
						}
					} else if tc.mode == "folder" {
						if id != "child/copy" || !strings.Contains(string(data), `"parents":["created"]`) {
							t.Fatal(id, string(data))
						}
					} else if id != "leaf/copy" {
						t.Fatal(id)
					}
					return driveReply(200, `{"id":"copied"}`)
				}
				if id != "leaf" || r.Method != "PATCH" {
					t.Fatal(r.URL)
				}
				if tc.action == "move" && (r.URL.Query().Get("removeParents") != "second" || r.URL.Query().Get("addParents") != "dest") {
					t.Fatal(r.URL)
				}
				return driveReply(200, "{}")
			})
			err := c.Change701(ctx, nil, op)
			if !errors.Is(err, tc.want) || tc.want == nil && writes == 0 || tc.mode == "folder" && writes != 2 {
				t.Fatal(err, writes)
			}
		})
	}
}
