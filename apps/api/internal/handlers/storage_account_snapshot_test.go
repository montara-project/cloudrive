package handlers

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
	"cloudrive/api/internal/oauth"
	"github.com/google/uuid"
	"golang.org/x/oauth2"
)

func (f *scaleFixture) connect(slug, creds string) models.StorageAccount {
	f.t.Helper()
	ctx := f.t.Context()
	provider, err := f.app.Repositories.Provider.GetBySlug(ctx, slug)
	if err != nil {
		f.t.Fatal(err)
	}
	repo := &f.app.Repositories.StorageAccount
	id := uuid.New()
	if err := repo.Create(ctx, models.StorageAccount{ID: id, OrganizationID: f.org, WorkspaceID: f.ws, OwnerUserID: f.uid, ProviderID: provider.ID, DisplayName: slug, ExternalAccountID: id.String(), Status: "active"}, []byte(creds)); err != nil {
		f.t.Fatal(err)
	}
	a, err := repo.Get(ctx, id)
	if err != nil {
		f.t.Fatal(err)
	}
	return a
}

func (f *scaleFixture) snapshot(a models.StorageAccount) *models.StorageAccountUsage {
	f.t.Helper()
	var page accountPage
	f.request("GET", "?workspace_id="+f.ws.String()+"&q="+a.DisplayName, 200, &page)
	for _, row := range page.Data {
		if row.ID == a.ID {
			return row.Usage
		}
	}
	f.t.Fatal("missing account")
	return nil
}

func TestStorageLocalSnapshot(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("statfs quota")
	}
	f := setupScale(t)
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	for _, name := range []string{"one", "two"} {
		if err := os.Mkdir(root+"/"+name, 0700); err != nil {
			t.Fatal(err)
		}
	}
	a := f.connect("local", `{"subfolder":"one"}`)
	b := f.connect("local", `{"subfolder":"two"}`)
	for _, row := range []models.StorageAccount{a, b} {
		f.request("GET", "/"+row.ID.String()+"/quota", 200, nil)
	}
	u, v := f.snapshot(a), f.snapshot(b)
	if u == nil || v == nil || u.QuotaGroup == nil || v.QuotaGroup == nil || *u.QuotaGroup != *v.QuotaGroup || u.TotalBytes == nil {
		t.Fatal(u, v)
	}
	var summary struct{ Data models.StorageSummary }
	f.request("GET", "/summary?workspace_id="+f.ws.String(), 200, &summary)
	if summary.Data.Quota.Accounts != 2 || summary.Data.Quota.TotalBytes != *u.TotalBytes || summary.Data.Quota.UsedBytes != v.UsedBytes {
		t.Fatal(summary)
	}
	t.Setenv("LOCAL_STORAGE_ROOT", "")
	f.request("GET", "/"+a.ID.String()+"/quota", 502, nil)
	if !f.snapshot(a).CheckedAt.Equal(u.CheckedAt) {
		t.Fatal("502 overwrote snapshot")
	}
}

func TestStorageS3Snapshot(t *testing.T) {
	f := setupScale(t)
	var calls atomic.Int32
	release := make(chan struct{})
	unblock := sync.OnceFunc(func() { close(release) })
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		<-release
		if strings.Contains(r.URL.Path, "broken") {
			w.WriteHeader(403)
			return
		}
		fmt.Fprint(w, `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>file</Key><Size>321</Size></Contents></ListBucketResult>`)
	}))
	defer srv.Close()
	defer unblock()
	creds := fmt.Sprintf(`{"endpoint":%q,"secure":false,"region":"us-east-1","bucket":"demo","access_key_id":"test","secret_access_key":"test"}`, strings.TrimPrefix(srv.URL, "http://"))
	a := f.connect("s3_compatible", creds)
	repo := &f.app.Repositories.StorageAccount
	save := func(row models.StorageAccount) {
		if err := repo.UpsertUsage(t.Context(), row, models.StorageAccountUsage{UsedBytes: 11, Partial: true}); err != nil {
			t.Fatal(err)
		}
	}
	save(a)
	before := f.snapshot(a)
	quota := func() connectors.S3Usage {
		var res struct{ Data connectors.S3Usage }
		f.request("GET", "/"+a.ID.String()+"/quota", 200, &res)
		return res.Data
	}
	if !quota().Pending || !quota().Pending || !f.snapshot(a).CheckedAt.Equal(before.CheckedAt) {
		t.Fatal("pending replaced snapshot")
	}
	f.request("GET", "/summary?workspace_id="+f.ws.String(), 200, nil)
	unblock()
	poll := func() connectors.S3Usage {
		deadline := time.Now().Add(3 * time.Second)
		for time.Now().Before(deadline) {
			if result := quota(); !result.Pending {
				return result
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatal("S3 scan timed out")
		return connectors.S3Usage{}
	}
	if poll().Used != 321 || quota().Used != 321 || calls.Load() != 1 {
		t.Fatal("scan not cached", calls.Load())
	}
	u := f.snapshot(a)
	if u == nil || u.UsedBytes != 321 || u.Partial || u.TotalBytes != nil {
		t.Fatal(u)
	}
	current, err := repo.Get(t.Context(), a.ID)
	if err != nil || !current.UpdatedAt.Equal(a.UpdatedAt) {
		t.Fatal("snapshot changed revision", err)
	}
	if err := repo.UpdateCredentials(t.Context(), a.ID, []byte(strings.Replace(creds, "demo", "broken", 1))); err != nil {
		t.Fatal(err)
	}
	f.app.AccountsChanged()
	save(a)
	if f.snapshot(a) != nil {
		t.Fatal("old revision restored usage after rotation")
	}
	current, err = repo.Get(t.Context(), a.ID)
	if err != nil {
		t.Fatal(err)
	}
	save(current)
	if !quota().Pending || !poll().Unavailable || f.snapshot(a).UsedBytes != 11 || calls.Load() != 2 {
		t.Fatal("failure overwrote previous usage", calls.Load())
	}
	current.Settings = []byte(`{"bucket":"another"}`)
	if err := repo.Update(t.Context(), current); err != nil || f.snapshot(a) != nil {
		t.Fatal("settings invalidation", err)
	}
}

type quotaTransport func(*http.Request) (*http.Response, error)

func (q quotaTransport) RoundTrip(r *http.Request) (*http.Response, error) { return q(r) }

func TestStorageOAuthSnapshot(t *testing.T) {
	f := setupScale(t)
	f.app.Connectors.GoogleClientID = "test"
	f.app.Connectors.GoogleClientSecret = "test"
	repo := &f.app.Repositories.StorageAccount
	f.app.OAuth = oauth.NewManager(repo, f.app.Connectors.Flow, f.app.Logger)
	a := f.connect("google_drive", `{"access_token":"test","refresh_token":"test","expires_at":"2099-01-01T00:00:00Z"}`)
	var calls atomic.Int32
	client := &http.Client{Transport: quotaTransport(func(req *http.Request) (*http.Response, error) {
		if _, ok := req.Context().Deadline(); !ok {
			return nil, fmt.Errorf("profile lacks timeout")
		}
		limit, used := 100, 30
		switch calls.Add(1) {
		case 2:
			return nil, context.DeadlineExceeded
		case 3:
			limit = 0
		case 4:
			used = -1 // constraint violation must not fail the request
		}
		body := fmt.Sprintf(`{"user":{"emailAddress":"test@example.invalid"},"storageQuota":{"limit":"%d","usage":"%d"}}`, limit, used)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	f.ctx = context.WithValue(t.Context(), oauth2.HTTPClient, client)
	path := "/" + a.ID.String() + "/quota"
	f.request("GET", path, 200, nil)
	first := f.snapshot(a)
	if first == nil || first.TotalBytes == nil || *first.TotalBytes != 100 || first.UsedBytes != 30 {
		t.Fatal(first)
	}
	f.request("GET", path, 502, nil)
	if !f.snapshot(a).CheckedAt.Equal(first.CheckedAt) {
		t.Fatal("timeout replaced snapshot")
	}
	f.request("GET", path, 200, nil)
	next := f.snapshot(a)
	if next.TotalBytes != nil || next.UsedBytes != 30 {
		t.Fatal(next)
	}
	f.request("GET", path, 200, nil)
	if !f.snapshot(a).CheckedAt.Equal(next.CheckedAt) || calls.Load() != 4 {
		t.Fatal("invalid data replaced snapshot or unexpected fanout")
	}
}
