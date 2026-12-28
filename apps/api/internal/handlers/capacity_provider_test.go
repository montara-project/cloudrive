package handlers

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestCapacityOtherProvidersPostgres(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("statfs quota")
	}
	f := setupScale(t)
	f.app.DB = f.db
	root := t.TempDir()
	t.Setenv("LOCAL_STORAGE_ROOT", root)
	if err := os.Mkdir(root+"/one", 0700); err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "broken") {
			w.WriteHeader(403)
			return
		}
		fmt.Fprint(w, `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>file</Key><Size>321</Size></Contents></ListBucketResult>`)
	}))
	defer srv.Close()
	bucket := func(name string) uuid.UUID {
		return f.connect("s3_compatible", fmt.Sprintf(`{"endpoint":%q,"secure":false,"region":"us-east-1","bucket":%q,"access_key_id":"test","secret_access_key":"test"}`, strings.TrimPrefix(srv.URL, "http://"), name)).ID
	}
	disk, good, broken := f.connect("local", `{"subfolder":"one"}`).ID, bucket("demo"), bucket("broken")
	measureCapacities(t.Context(), f.app, []uuid.UUID{disk})
	ids, err := claimCapacity(t.Context(), f.db, f.ws, []string{}, 0, 0)
	if err != nil || len(ids) != 3 {
		t.Fatal(ids, err)
	}
	measureCapacities(t.Context(), f.app, ids)
	report, err := loadCapacity(t.Context(), f.db, f.ws)
	if err != nil {
		t.Fatal(err)
	}
	if v := report.of(disk); v.QuotaKind != "filesystem" || v.Total == nil || v.Available == nil || v.Reserve != 0 || v.Other != nil {
		t.Fatalf("%+v", v)
	}
	if v := report.of(good); v.QuotaKind != "none" || *v.Used != 321 || v.Total != nil || v.Available != nil || v.Level != "unknown" || v.Partial {
		t.Fatalf("%+v", v)
	}
	if v := report.of(broken); v.Failure != "unavailable" || v.Used != nil {
		t.Fatalf("%+v", v)
	}
	// New bucket settings mean another storage.
	f.exec(`UPDATE storage_accounts SET settings='{"bucket":"next"}' WHERE id=$1`, good)
	if report, err = loadCapacity(t.Context(), f.db, f.ws); err != nil || report.of(good).Used != nil {
		t.Fatalf("%+v %v", report.of(good), err)
	}
}
