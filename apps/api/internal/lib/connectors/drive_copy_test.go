package connectors

import (
	"context"
	"errors"
	"golang.org/x/oauth2"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestDriveCopyNames(t *testing.T) {
	for name, want := range map[string]string{
		".env":           " (1).env",
		"laporan.tar.gz": "laporan.tar (1).gz",
		"猫":              "猫 (1)",
		"busy.txt":       "busy (2).txt",
	} {
		t.Run(name, func(t *testing.T) {
			transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
				if r.Method == "GET" {
					q := r.URL.Query().Get("q")
					if strings.Contains(q, "name = 'folder'") {
						return driveReply(200, `{"files":[{"id":"dir","mimeType":"application/vnd.google-apps.folder"}]}`)
					}
					if !strings.Contains(q, "'dir' in parents") {
						t.Fatal(q)
					}
					if strings.Contains(q, "name = 'busy (1).txt'") {
						return driveReply(200, `{"files":[{"id":"existing"}]}`)
					}
					return driveReply(200, `{"files":[]}`)
				}
				b, err := io.ReadAll(r.Body)
				if err != nil || !strings.Contains(string(b), `"name":"`+want+`"`) || !strings.Contains(string(b), `"parents":["dir"]`) {
					t.Fatal(err, string(b))
				}
				return driveReply(200, `{"id":"new"}`)
			})
			ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
			c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
			key, err := UploadCopy(ctx, c, DriveOperation{Action: "upload", Key: "folder/" + name, Body: strings.NewReader("")})
			if err != nil || key != "folder/"+want {
				t.Fatal(key, err)
			}
		})
	}
}

func TestDriveConcurrentUploads(t *testing.T) {
	started, release := make(chan struct{}), make(chan struct{})
	transport := driveHTTP(func(r *http.Request) (*http.Response, error) {
		if r.Method == "GET" {
			return driveReply(200, `{"files":[]}`)
		}
		b, _ := io.ReadAll(r.Body)
		if strings.Contains(string(b), `"name":"x (1)"`) {
			close(started)
			<-release
		} else if !strings.Contains(string(b), `"name":"x (2)"`) {
			t.Error(string(b))
		}
		return driveReply(200, `{"id":"new"}`)
	})
	ctx := context.WithValue(t.Context(), oauth2.HTTPClient, &http.Client{Transport: transport})
	c := &gdriveConnector{rootFolder: "root", tokenSrc: oauth2.StaticTokenSource(&oauth2.Token{AccessToken: "test"})}
	upload := func(key string) DriveOperation {
		return DriveOperation{Action: "upload", Key: key, Body: strings.NewReader("abc"), Size: 3}
	}
	done := make(chan error, 1)
	go func() { _, err := UploadCopy(ctx, c, upload("x")); done <- err }()
	select {
	case <-started:
	case err := <-done:
		t.Fatal("first upload did not start", err)
	}
	_, _, collision := c.Drive(ctx, upload("x (1)"))
	key, err := UploadCopy(ctx, c, upload("x"))
	close(release)
	if first := <-done; first != nil || !errors.Is(collision, ErrCollision) || key != "x (2)" || err != nil {
		t.Fatal(first, collision, key, err)
	}
}
