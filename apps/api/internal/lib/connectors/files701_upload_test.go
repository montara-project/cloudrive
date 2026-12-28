package connectors

import (
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestFiles701DuringUpload(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	ctx, c := metadataTest("scope", func(r *http.Request) (*http.Response, error) {
		if r.Method == "POST" && strings.HasPrefix(r.URL.Path, "/upload/") {
			close(started)
			<-release
			return driveReply(200, `{"id":"new"}`)
		}
		if r.Method == "PATCH" {
			return driveReply(200, "{}")
		}
		if r.URL.Path == "/drive/v3/files" {
			if r.URL.Query().Get("q") == driveNameQuery("same", "scope") {
				return driveReply(200, `{"files":[{"id":"one","name":"same","mimeType":"application/vnd.google-apps.folder"}]}`)
			}
			return driveReply(200, `{"files":[]}`)
		}
		id := strings.TrimPrefix(r.URL.Path, "/drive/v3/files/")
		switch id {
		case "scope":
			return driveReply(200, `{"id":"scope","mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true}}`)
		case "one", "two":
			return driveReply(200, `{"id":"`+id+`","name":"same","parents":["scope"],"mimeType":"application/vnd.google-apps.folder","trashed":false,"capabilities":{"canListChildren":true,"canAddChildren":true,"canTrash":true,"canRename":true}}`)
		case "file":
			return driveReply(200, `{"id":"file","name":"busy","parents":["scope"],"mimeType":"text/plain","trashed":false,"capabilities":{"canMoveItemWithinDrive":true,"canRename":true}}`)
		case "sibling":
			return driveReply(200, `{"id":"sibling","name":"other","parents":["one"],"mimeType":"text/plain","trashed":false,"capabilities":{"canRename":true}}`)
		}
		return driveReply(404, "")
	})
	done := make(chan error, 1)
	go func() {
		_, _, err := c.Drive(ctx, DriveOperation{Action: "upload", Key: "same/busy", Body: strings.NewReader("abc"), Size: 3})
		done <- err
	}()
	defer close(release)
	select {
	case <-started:
	case err := <-done:
		t.Fatal(err)
	case <-time.After(3 * time.Second):
		t.Fatal("upload not started")
	}
	for _, tc := range []struct {
		op   File701Change
		want error
	}{
		{File701Change{Action: "star", ID: "one", Key: "same"}, nil},
		{File701Change{Action: "unstar", ID: "file", Key: "busy"}, nil},
		{File701Change{Action: "rename", ID: "sibling", Key: "same/other", Name: "safe"}, nil},
		{File701Change{Action: "rename", ID: "sibling", Key: "same/other", Name: "busy"}, ErrCollision},
		{File701Change{Action: "trash", ID: "one", Key: "same", Confirm: "one"}, ErrCollision},
		{File701Change{Action: "trash", ID: "two", Key: "same", Confirm: "two"}, nil},
		{File701Change{Action: "move", ID: "file", Key: "busy", Confirm: "file", Destination: "same", Folder: "one"}, ErrCollision},
		{File701Change{Action: "move", ID: "file", Key: "busy", Confirm: "file", Destination: "same", Folder: "two"}, nil},
	} {
		if err := c.Change701(ctx, nil, tc.op); !errors.Is(err, tc.want) {
			t.Errorf("%+v: %v want %v", tc.op, err, tc.want)
		}
	}
	release <- struct{}{}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if err := c.Change701(ctx, nil, File701Change{Action: "trash", ID: "one", Key: "same", Confirm: "one"}); err != nil {
		t.Fatal(err)
	}
}

func TestFiles701PendingAndReplace(t *testing.T) {
	s := files701Session{gdriveConnector: &gdriveConnector{uploads: map[string]driveReservation{"docs/a": {}, "other/x": {parent: "p", ids: map[string]bool{"replace": true}}}}}
	if !s.reserved("docs", "root", "folder") || !s.reserved("docs/a", "folder", "") || s.reserved("doc", "root", "") || s.reserved("docs/b", "folder", "") || !s.reserved("moved/x", "new", "replace") {
		t.Fatal("incorrect reservation scope")
	}
}
