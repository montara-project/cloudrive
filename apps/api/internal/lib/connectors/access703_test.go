package connectors

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestAccess703ACL(t *testing.T) {
	const email = "pat@example.test"
	for _, tc := range []struct{ action, role, expected string }{
		{"invite", "admin", "POST files/doc/permissions"},
		{"link", "owner", "POST files/doc/permissions"},
		{"link", "admin", ""},
		{"update", "admin", "PATCH files/doc/permissions/p"},
		{"remove", "admin", "DELETE files/doc/permissions/p"},
		{"offer", "owner", "PATCH files/doc/permissions/p"},
		{"transfer", "owner", "PATCH files/doc/permissions/p"},
		{"transfer", "admin", ""},
		{"accept", "owner", "PATCH files/doc/permissions/p"},
		{"accept", "admin", ""},
		{"cancel", "owner", "PATCH files/doc/permissions/p"},
		{"offer", "member", ""},
	} {
		t.Run(tc.action+"-"+tc.role, func(t *testing.T) {
			writes := 0
			ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
				path := strings.TrimPrefix(r.URL.Path, "/drive/v3/")
				q := r.URL.Query()
				if r.Method != "GET" {
					writes++
					if tc.expected != r.Method+" "+path || q.Get("supportsAllDrives") != "true" {
						t.Fatalf("unexpected write %s %s", r.Method, path)
					}
					var body string
					if r.Body != nil {
						b, _ := io.ReadAll(r.Body)
						body = string(b)
					}
					switch tc.action {
					case "link":
						if !strings.Contains(body, `"allowFileDiscovery":false`) || !strings.Contains(body, `"type":"anyone"`) {
							t.Fatal(body)
						}
					case "invite":
						if !strings.Contains(body, "new@example.test") || q.Get("sendNotificationEmail") != "true" {
							t.Fatal(body)
						}
					case "transfer", "accept":
						if !strings.Contains(body, `"role":"owner"`) || q.Get("transferOwnership") != "true" {
							t.Fatal(body)
						}
					case "offer", "cancel":
						if !strings.Contains(body, fmt.Sprintf(`"pendingOwner":%t`, tc.action == "offer")) || q.Has("transferOwnership") {
							t.Fatal(body)
						}
					case "update":
						if body != `{"role":"commenter"}` {
							t.Fatal(body)
						}
					}
					return driveReply(200, `{}`)
				}
				switch path {
				case "files/root":
					return driveReply(200, `{"id":"actual"}`)
				case "files/doc":
					return driveReply(200, fmt.Sprintf(`{"id":"doc","name":"Sample","parents":["actual"],"trashed":false,"mimeType":"text/plain","ownedByMe":%t,"capabilities":{"canShare":true}}`, tc.action != "accept"))
				case "about":
					if tc.action == "accept" {
						return driveReply(200, `{"user":{"permissionId":"p"}}`)
					}
					return driveReply(200, `{"user":{"permissionId":"me"}}`)
				case "files/doc/permissions":
					if !strings.Contains(q.Get("fields"), "displayName") {
						t.Fatal("missing permission display name")
					}
					if q.Get("pageToken") == "" {
						return driveReply(200, `{"nextPageToken":"next"}`)
					}
					return driveReply(200, fmt.Sprintf(`{"permissions":[{"id":"p","emailAddress":"pat@example.test","type":"user","role":"writer","pendingOwner":%t}]}`, tc.action == "accept" || tc.action == "cancel"))
				}
				t.Fatal(path)
				return nil, nil
			})
			req := Access703Request{Action: tc.action, ID: "doc", Parent: "actual", Confirm: "Sample", Role: "commenter", Permission: "p", Previous: "writer", Email: email}
			if tc.action == "invite" {
				req.Email = "new@example.test"
			}
			_, e := c.GoogleAccess703(ctx, "change", req, tc.role)
			if tc.expected == "" {
				if !errors.Is(e, ErrDenied) || writes != 0 {
					t.Fatalf("wanted denial: %v %d", e, writes)
				}
			} else if e != nil || writes != 1 {
				t.Fatalf("expected one write: %v %d", e, writes)
			}
		})
	}
}

func TestAccess703Guards(t *testing.T) {
	ctx, c := metadataTest("restricted", func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" {
			t.Fatal("unexpected write")
		}
		switch r.URL.Path {
		case "/drive/v3/files/restricted":
			return driveReply(200, `{"id":"restricted","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`)
		case "/drive/v3/files/out":
			return driveReply(200, `{"id":"out","sharedWithMeTime":"2026","mimeType":"text/plain","trashed":false}`)
		case "/drive/v3/files/forged":
			return driveReply(200, `{"id":"other","mimeType":"text/plain","parents":["restricted"],"trashed":false}`)
		case "/drive/v3/files/no":
			return driveReply(200, `{"id":"no","name":"Doc","mimeType":"text/plain","parents":["restricted"],"trashed":false}`)
		case "/drive/v3/files/inside":
			return driveReply(200, `{"id":"inside","name":"Doc","mimeType":"text/plain","parents":["restricted"],"trashed":false,"capabilities":{"canShare":true}}`)
		case "/drive/v3/about":
			return driveReply(200, `{"user":{"permissionId":"me"}}`)
		case "/drive/v3/files/inside/permissions":
			return driveReply(200, `{"permissions":[{"id":"p","role":"reader","type":"user","permissionDetails":[{"inherited":true}]}]}`)
		}
		t.Fatal(r.URL.Path)
		return nil, nil
	})
	for _, op := range []string{"item", "change"} {
		if _, e := c.GoogleAccess703(ctx, op, Access703Request{ID: "inside"}, "member"); !errors.Is(e, ErrDenied) {
			t.Fatal("ACL exposed")
		}
	}
	if _, e := c.GoogleAccess703(ctx, "drives", Access703Request{}, "owner"); !errors.Is(e, ErrDenied) {
		t.Fatal("restricted drive discovery")
	}
	for _, id := range []string{"root", "../bad", "restricted", "out", "forged"} {
		if _, e := c.GoogleAccess703(ctx, "item", Access703Request{ID: id}, "owner"); e == nil {
			t.Fatal(id)
		}
	}
	for _, req := range []Access703Request{
		{ID: "inside", Action: "remove", Permission: "p", Previous: "reader", Parent: "restricted", Confirm: "Doc"},
		{ID: "inside", Action: "invite", Role: "owner", Email: "pat@example.test", Parent: "restricted", Confirm: "Doc"},
		{ID: "inside", Action: "link", Parent: "wrong", Confirm: "Doc", Role: "writer"},
		{ID: "inside", Action: "link", Parent: "restricted", Confirm: "wrong", Role: "writer"},
		{ID: "no", Action: "link", Parent: "restricted", Confirm: "Doc", Role: "writer"},
		{Action: "createDrive", Name: "New", Confirm: "New"},
	} {
		if _, e := c.GoogleAccess703(ctx, "change", req, "owner"); e == nil {
			t.Fatal(req.Action)
		}
	}
}

func TestAccess703SharedDrive(t *testing.T) {
	member, empty, manage := true, true, true
	writes := 0
	ctx, c := metadataTest("root", func(r *http.Request) (*http.Response, error) {
		if r.URL.Query().Has("useDomainAdminAccess") || r.URL.Query().Has("allowItemDeletion") {
			t.Fatal("privilege escalation")
		}
		if r.Method != "GET" {
			writes++
			if r.Method == "DELETE" && r.URL.Path == "/drive/v3/drives/team" && empty {
				return driveReply(200, "{}")
			}
			if r.Method == "POST" && r.URL.Path == "/drive/v3/files/team/permissions" && manage {
				return driveReply(200, "{}")
			}
			t.Fatalf("unexpected %s %s", r.Method, r.URL.Path)
		}
		switch r.URL.Path {
		case "/drive/v3/files/root":
			return driveReply(200, `{"id":"actual"}`)
		case "/drive/v3/drives":
			if !member {
				return driveReply(200, "{}")
			}
			return driveReply(200, `{"drives":[{"id":"team","name":"Team"}]}`)
		case "/drive/v3/files/team":
			return driveReply(200, `{"id":"team","driveId":"team","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true,"canShare":true}}`)
		case "/drive/v3/drives/team":
			return driveReply(200, fmt.Sprintf(`{"id":"team","name":"Team","capabilities":{"canManageMembers":%t,"canDeleteDrive":true}}`, manage))
		case "/drive/v3/files":
			if r.URL.Query().Get("driveId") != "team" {
				t.Fatal("wrong drive")
			}
			if empty {
				return driveReply(200, "{}")
			}
			return driveReply(200, `{"files":[{"id":"doc","parents":["team"],"driveId":"team","trashed":false}]}`)
		case "/drive/v3/about":
			return driveReply(200, `{"user":{"permissionId":"me"}}`)
		case "/drive/v3/files/team/permissions":
			return driveReply(200, "{}")
		}
		t.Fatal(r.URL.Path)
		return nil, nil
	})
	req := Access703Request{ID: "team", Confirm: "Team", Action: "invite", Email: "pat@example.test", Role: "fileOrganizer"}
	check := func(op, role string, allowed bool) {
		t.Helper()
		_, err := c.GoogleAccess703(ctx, op, req, role)
		if (err == nil) != allowed {
			t.Fatalf("%s %s %v", op, role, err)
		}
	}
	check("drives", "member", true)
	check("children", "member", true)
	member = false
	check("children", "member", false)
	member = true
	manage = false
	check("change", "admin", false)
	manage = true
	check("change", "admin", true)
	req.Role = "organizer"
	check("change", "admin", false)
	req.Action = "deleteDrive"
	check("change", "admin", false)
	empty = false
	check("change", "owner", false)
	empty = true
	check("change", "owner", true)
	if writes != 2 {
		t.Fatal(writes)
	}
}

func TestAccess703Incoming(t *testing.T) {
	var writes []string
	shared := true
	ctx, g := metadataTest("root", func(r *http.Request) (*http.Response, error) {
		if r.Method != "GET" {
			b, _ := io.ReadAll(r.Body)
			writes = append(writes, r.Method+" "+r.URL.Path+" "+string(b))
			return driveReply(200, "{}")
		}
		switch r.URL.Path {
		case "/drive/v3/files": // no pool files anywhere
			return driveReply(200, `{"files":[]}`)
		case "/drive/v3/files/root":
			return driveReply(200, `{"id":"actual"}`)
		case "/drive/v3/files/child":
			return driveReply(200, `{"id":"child","mimeType":"application/vnd.google-apps.folder","trashed":false,"name":"Nested","parents":["shared"],"capabilities":{"canListChildren":true,"canAddChildren":true,"canRename":true,"canTrash":true}}`)
		case "/drive/v3/files/shared":
			if !shared {
				return driveReply(403, "{}")
			}
			return driveReply(200, `{"id":"shared","mimeType":"application/vnd.google-apps.folder","trashed":false,"sharedWithMeTime":"2026","capabilities":{"canListChildren":true}}`)
		}
		t.Fatal(r.URL.Path)
		return nil, nil
	})
	req := Access703Request{ID: "child", Name: "New", Parent: "shared", Confirm: "Nested"}
	for _, act := range []string{"folder", "rename", "trash"} {
		req.Action = act
		if _, err := g.GoogleAccess703(ctx, "change", req, "admin"); err != nil {
			t.Fatal(err)
		}
	}
	shared = false
	if _, err := g.GoogleAccess703(ctx, "change", req, "admin"); !errors.Is(err, ErrDenied) {
		t.Fatal("lost scope")
	}
	if len(writes) != 3 || !strings.Contains(writes[0], `"parents":["child"]`) || !strings.Contains(writes[1], `"name":"New"`) || !strings.Contains(writes[2], `"trashed":true`) {
		t.Fatal(writes)
	}
}
