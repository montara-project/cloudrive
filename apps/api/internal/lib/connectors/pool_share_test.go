package connectors

import (
	"io"
	"net/http"
	"testing"
)

func TestPoolShare(t *testing.T) {
	target := PoolIdentity{PermissionID: "alice", Email: "alice@example.test"}
	for _, role := range []string{"", "reader", "writer", "owner", "denied", "scope", "race"} {
		t.Run("existing-"+role, func(t *testing.T) {
			writes := 0
			ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
				const path = "/drive/v3/files/folder/permissions"
				if r.URL.Query().Get("supportsAllDrives") != "true" {
					t.Fatal("missing supportsAllDrives")
				}
				if r.Method == "GET" && r.URL.Path == path+"/alice" {
					if role == "" || role == "denied" || role == "race" && writes == 0 {
						return driveReply(404, "")
					}
					current := role
					if role == "race" {
						current = "writer"
					}
					return driveReply(200, `{"id":"alice","type":"user","role":"`+current+`"}`)
				}
				writes++
				body, _ := io.ReadAll(r.Body)
				if role == "reader" {
					if r.Method != "PATCH" || r.URL.Path != path+"/alice" || string(body) != `{"role":"writer"}` {
						t.Fatalf("bad update %v %s", r.URL, body)
					}
				} else if r.Method != "POST" || r.URL.Path != path || r.URL.Query().Get("sendNotificationEmail") != "false" || string(body) != `{"emailAddress":"alice@example.test","role":"writer","type":"user"}` {
					t.Fatalf("bad share %v %s", r.URL, body)
				}
				if role == "denied" {
					return driveReply(403, "")
				}
				if role == "race" {
					return driveReply(409, "")
				}
				return driveReply(200, `{"id":"alice","role":"writer"}`)
			})
			c.fullDrive = role != "scope"
			got, err := c.PoolShare(ctx, "folder", target)
			wantWrites, wantID, wantErr := 1, "alice", error(nil)
			switch role {
			case "writer", "owner":
				wantWrites = 0
			case "scope":
				wantWrites, wantID, wantErr = 0, "", ErrPoolShareScope
			case "denied":
				wantID, wantErr = "", ErrDenied
			}
			if got != wantID || err != wantErr || writes != wantWrites {
				t.Fatalf("got %q, %v, %d writes", got, err, writes)
			}
		})
	}
}
