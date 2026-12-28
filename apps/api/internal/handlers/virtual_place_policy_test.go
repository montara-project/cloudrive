package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"testing"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
)

func TestVirtualPick(t *testing.T) {
	a, b, c := uuid.UUID{1}, uuid.UUID{2}, uuid.UUID{3}
	n := func(v int64) *int64 { return &v }
	list := []virtualCandidate{{c, 2, nil}, {b, 1, n(50)}, {a, 1, n(20)}}
	rule := func(raw string) []virtualRuleInput {
		var r []virtualRuleInput
		if err := json.Unmarshal([]byte(raw), &r); err != nil {
			t.Fatal(err)
		}
		return r
	}
	to := func(id uuid.UUID, rest string) string { return fmt.Sprintf(`{%s"account_id":%q}`, rest, id) }
	for name, tc := range map[string]struct {
		policy, rules, key string
		last               uuid.UUID
		bytes, size        int64
		want               uuid.UUID
	}{
		"priority ties by id":       {policy: "priority", bytes: 5, want: a},
		"priority next when full":   {policy: "priority", bytes: 21, want: b},
		"priority unknown last":     {policy: "priority", bytes: 51, want: c},
		"most free":                 {policy: "most_free", bytes: 5, want: b},
		"most free unknown last":    {policy: "most_free", bytes: 51, want: c},
		"round robin start":         {policy: "round_robin", bytes: 5, want: a},
		"round robin next":          {policy: "round_robin", last: a, bytes: 5, want: b},
		"round robin wraps":         {policy: "round_robin", last: c, bytes: 5, want: a},
		"round robin skips full":    {policy: "round_robin", last: c, bytes: 21, want: b},
		"round robin only itself":   {policy: "round_robin", last: c, bytes: 51, want: c},
		"round robin member gone":   {policy: "round_robin", last: uuid.UUID{9}, bytes: 5, want: a},
		"rule in array order":       {policy: "rules", rules: "[" + to(b, `"prefix":"p/",`) + "," + to(c, "") + "]", key: "p/x", bytes: 5, want: b},
		"rule needs all conditions": {policy: "rules", rules: "[" + to(b, `"prefix":"p/","min_bytes":6,`) + "]", key: "p/x", bytes: 5, size: 5, want: a},
		"rule bounds are inclusive": {policy: "rules", rules: "[" + to(b, `"min_bytes":5,"max_bytes":5,`) + "]", key: "x", bytes: 5, size: 5, want: b},
		"rule size of a multipart":  {policy: "rules", rules: "[" + to(b, `"min_bytes":100,`) + "]", key: "x", bytes: 5, size: math.MaxInt64, want: b},
		"rule prefix case":          {policy: "rules", rules: "[" + to(b, `"prefix":"P/",`) + "]", key: "p/x", bytes: 5, want: a},
		"rule extension":            {policy: "rules", rules: "[" + to(b, `"extensions":["jpg","tar.gz"],`) + "]", key: "p.jpg/x.TAR.GZ", bytes: 5, want: b},
		"rule extension in folder":  {policy: "rules", rules: "[" + to(b, `"extensions":["jpg"],`) + "]", key: "p.jpg/x", bytes: 5, want: a},
		"rule full falls back":      {policy: "rules", rules: "[" + to(a, "") + "]", key: "x", bytes: 21, want: b},
	} {
		if got := virtualPick(tc.policy, rule(max(tc.rules, "[]")), list, tc.last, tc.key, tc.bytes, tc.size); got != tc.want {
			t.Errorf("%s: got %v want %v", name, got, tc.want)
		}
	}
	if virtualPick("most_free", nil, list[1:], uuid.Nil, "x", 51, 51) != uuid.Nil {
		t.Error("placed on a full account")
	}
}

func TestVirtualRejected(t *testing.T) {
	for _, err := range []error{errVirtualFull, connectors.ErrGoogleQuota, connectors.ErrGoogleAccountDenied, minio.ErrorResponse{StatusCode: 403},
		errors.New("dropbox upload failed: status 409: insufficient_space"), errors.New("onedrive upload failed: status 507: x")} {
		if !virtualRejected(err) {
			t.Errorf("not rejected: %v", err)
		}
	}
	for _, err := range []error{nil, context.DeadlineExceeded, connectors.ErrPoolUnavailable, connectors.ErrCollision, minio.ErrorResponse{StatusCode: 500}, minio.ErrorResponse{},
		minio.ErrorResponse{StatusCode: 408}, errors.New("onedrive upload failed: status 408: x"), errors.New("onedrive upload failed: status 503: x"), errors.New("onedrive item failed: status 404: x")} {
		if virtualRejected(err) {
			t.Errorf("uncertain, but rejected: %v", err)
		}
	}
}

func TestVirtualPlaceS3Postgres(t *testing.T) {
	f := setupPlace(t, "priority")
	google := f.app.Connectors.Credentials
	f.app.Connectors.Credentials = func(ctx context.Context, id uuid.UUID) ([]byte, error) {
		if _, ok := f.drive.users[id]; ok {
			return google(ctx, id)
		}
		return f.app.Repositories.StorageAccount.Credentials(ctx, id)
	}
	creds := `{"endpoint":"s3.example.invalid","region":"r","bucket":%q,"access_key_id":%q,"secret_access_key":"s"}`
	bucket := f.connect("s3_compatible", fmt.Sprintf(creds, "one", "key")).ID
	t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", bucket) })
	f.exec("INSERT INTO virtual_pool_members(pool_id,account_id,priority,limit_bytes) VALUES($1,$2,0,100),($1,$3,1,NULL)", f.pool, bucket, f.owner)
	t.Cleanup(func() {
		f.exec("DELETE FROM virtual_placements WHERE pool_id=$1", f.pool)
		f.exec("DELETE FROM virtual_pool_members WHERE pool_id=$1", f.pool)
	})
	got, err := f.place(virtualNeed{Bytes: 60})
	f.want(got, err, bucket, nil)
	got, err = f.place(virtualNeed{Bytes: 41}) // unknown quota, so the limit decides
	f.want(got, err, f.owner, nil)
	f.exec("UPDATE virtual_pool_members SET limit_bytes=NULL WHERE pool_id=$1", f.pool)
	got, err = f.place(virtualNeed{Bytes: 41})
	f.want(got, err, bucket, nil)
	got, err = f.place(virtualNeed{Bytes: 5<<30 + 1}) // more than one PutObject can store
	f.want(got, err, f.owner, nil)

	owner := func() string {
		target, err := virtualOpen(t.Context(), f.app, f.ws, bucket)
		if err != nil {
			t.Fatal(err)
		}
		return target.Owner
	}
	replace := func(name, key string) {
		if err := f.app.Repositories.StorageAccount.UpdateCredentials(t.Context(), bucket, []byte(fmt.Sprintf(creds, name, key))); err != nil {
			t.Fatal(err)
		}
	}
	first := owner()
	if replace("one", "rotated"); owner() != first {
		t.Fatal("a new key changed the location")
	}
	if replace("two", "rotated"); owner() == first {
		t.Fatal("a new bucket kept the location")
	}
}
