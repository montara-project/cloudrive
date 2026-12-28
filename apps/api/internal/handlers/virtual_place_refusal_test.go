package handlers

import (
	"errors"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
)

func TestVirtualRefusalPostgres(t *testing.T) {
	refuse := func(f *engineFixture, err error, accounts ...uuid.UUID) {
		f.fail(func(op string, account uuid.UUID) (error, bool) {
			for _, id := range accounts {
				if op == "put" && account == id {
					return err, false
				}
			}
			return nil, true
		})
	}
	// A stream cannot be sent twice, as in every HTTP and S3 upload.
	put := func(f *engineFixture, content string) error {
		_, err := f.PutObject(t.Context(), content, plainReader(content), int64(len(content)), "")
		return err
	}
	for name, tc := range map[string]struct {
		err    error
		cooled bool
	}{
		"access denied":   {minio.ErrorResponse{StatusCode: 403}, true},
		"storage full":    {connectors.ErrPoolStorageFull, true},
		"onedrive full":   {errors.New("onedrive upload failed: status 507: x"), true},
		"bad file":        {minio.ErrorResponse{StatusCode: 400}, false},
		"file too large":  {errors.New("dropbox upload failed: status 413: x"), false},
		"server error":    {minio.ErrorResponse{StatusCode: 503}, false},
		"connection lost": {errors.New("connection reset"), false},
	} {
		t.Run(name, func(t *testing.T) {
			f := setupEngine(t)
			refuse(f, tc.err, f.owner)
			if put(f, "one") == nil {
				t.Fatal("a refused stream was reported as stored")
			}
			if len(f.store.files[f.solo]) != 0 {
				t.Fatal("sent an incomplete stream to another member")
			}
			if err := put(f, "two"); (err == nil) != tc.cooled || len(f.store.files[f.solo]) != map[bool]int{true: 1}[tc.cooled] {
				t.Fatalf("next upload: %v, files %v", err, f.store.files)
			}
		})
	}
	t.Run("last resort", func(t *testing.T) {
		f := setupEngine(t)
		refuse(f, connectors.ErrDenied, f.owner, f.solo)
		for _, content := range []string{"one", "two"} {
			wantError(t, put(f, content), connectors.ErrDenied)
		}
		f.fail(nil)
		if err := put(f, "three"); err != nil || len(f.store.files[f.owner]) != 1 {
			t.Fatal(err, f.store.files)
		}
		// That success ends the cooldown of the first member only.
		if err := put(f, "four"); err != nil || len(f.store.files[f.owner]) != 2 {
			t.Fatal(err, f.store.files)
		}
		f.settled(2)
	})
	t.Run("changed credentials", func(t *testing.T) {
		f := setupEngine(t)
		refuse(f, connectors.ErrDenied, f.owner)
		wantError(t, put(f, "one"), connectors.ErrDenied)
		f.fail(nil)
		f.exec("UPDATE storage_accounts SET category_epoch=gen_random_uuid() WHERE id=$1", f.owner)
		if err := put(f, "two"); err != nil || len(f.store.files[f.owner]) != 1 {
			t.Fatal(err, f.store.files)
		}
	})
	t.Run("multipart", func(t *testing.T) {
		f := setupEngine(t)
		up, err := f.CreateMultipartUpload(t.Context(), "k", "")
		if err != nil {
			t.Fatal(err)
		}
		part := func(n int) error {
			_, err := f.UploadPart(t.Context(), "k", up.UploadID, n, plainReader("part"), 4)
			return err
		}
		wantError(t, part(1), nil)
		refuse(f, connectors.ErrDenied, f.owner)
		wantError(t, part(2), connectors.ErrDenied)
		wantError(t, part(2), nil) // leaves the account of the first part
		if len(f.store.files[f.owner]) != 1 || len(f.store.files[f.solo]) != 1 {
			t.Fatal(f.store.files)
		}
		wantError(t, f.AbortMultipartUpload(t.Context(), "k", up.UploadID), nil)
		f.exec("DELETE FROM virtual_uploads WHERE pool_id=$1", f.virtualEngine.pool)
	})
}
