package handlers

import (
	"encoding/json"
	"errors"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

func TestCategoryControlPostgres(t *testing.T) {
	f := setupScale(t)
	f.app.DB = f.db
	h := s3GatewayHandler{app: f.app}
	f.api.Post("/:wsId/control", h.DriveCategoryControl)
	f.api.Get("/:wsId/history", h.DriveCategoryHistory)
	f.api.Get("/:wsId/status", h.DriveCategoryStatus)
	id := uuid.New()
	f.exec(`INSERT INTO storage_accounts(id,organization_id,workspace_id,provider_id,owner_user_id,display_name,external_account_id,status)
 SELECT $1,$2,$3,id,$4,'fixture','fixture','active' FROM providers WHERE slug='local'`, id, f.org, f.ws, f.uid)
	t.Cleanup(func() { f.exec("DELETE FROM storage_accounts WHERE id=$1", id) })
	ctx := t.Context()
	pg := postgresCategories{f.db}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	request := func(ws uuid.UUID, path, action string, status int, out any) {
		t.Helper()
		method := "GET"
		if action != "" {
			method = "POST"
		}
		req := httptest.NewRequest(method, "/"+ws.String()+"/"+path, strings.NewReader(`{"account_id":"`+id.String()+`","action":"`+action+`"}`))
		req.Header.Set("Content-Type", "application/json")
		if strings.Contains(path, "outsider") {
			req.Header.Set("X-Outsider", "yes")
		}
		res, err := f.api.Test(req)
		must(err)
		defer res.Body.Close()
		data, err := io.ReadAll(res.Body)
		must(err)
		if res.StatusCode != status {
			t.Fatalf("%s %s: %d %s", path, action, res.StatusCode, data)
		}
		if out != nil {
			must(json.Unmarshal(data, out))
		}
	}
	control := func(action string) { t.Helper(); request(f.ws, "control", action, 200, nil) }
	monitor := func(status string, manage bool, files int) {
		t.Helper()
		var out struct {
			Manage   bool `json:"can_manage"`
			Accounts []syncAccount
			Indexing bool
		}
		request(f.ws, "status?monitor=1", "", 200, &out)
		if out.Manage != manage || len(out.Accounts) != 1 || out.Accounts[0].Status != status || out.Accounts[0].Files != files || status == "paused" && out.Indexing {
			t.Fatalf("expected %s %+v", status, out)
		}
	}
	account := func() accountWithProvider {
		list, err := pg.Accounts(ctx)
		must(err)
		for _, a := range list {
			if a.ID == id {
				return a.accountWithProvider
			}
		}
		return accountWithProvider{}
	}
	a := account()
	monitor("queued", false, 0)
	request(f.ws, "control", "pause", 403, nil)
	request(f.ws, "control?outsider", "pause", 403, nil)
	request(f.ws, "history?outsider", "", 403, nil)
	request(f.ws, "history?page=0", "", 400, nil)
	f.exec("UPDATE organization_members SET role='admin' WHERE organization_id=$1", f.org)
	request(f.other, "control", "pause", 404, nil)
	request(f.ws, "control", "bogus", 400, nil)
	started, release := make(chan struct{}, 2), make(chan struct{})
	result := make(chan error, 2)
	provider := scanProvider{list: func(string, string) (connectors.ListPage, error) {
		started <- struct{}{}
		<-release
		return connectors.ListPage{Objects: []connectors.Object{{Key: "old.jpg"}}}, nil
	}}
	step := func() error { _, err := provider.scanner(pg).step(ctx, a, &categorySample{}); return err }
	for range 2 {
		go func() { result <- step() }()
	}
	for range 2 {
		select {
		case <-started:
		case <-time.After(5 * time.Second):
			t.Fatal("first page blocked")
		}
	}
	control("pause")
	close(release)
	for range 2 {
		if err := <-result; !errors.Is(err, errCategoryChanged) {
			t.Fatal(err)
		}
	}
	monitor("paused", true, 0)
	request(f.ws, "control", "sync", 409, nil)
	f.exec("UPDATE storage_accounts SET category_epoch=gen_random_uuid() WHERE id=$1", id)
	if account().ID != uuid.Nil {
		t.Fatal("paused account scheduled after reconnect")
	}
	must(step())
	monitor("paused", true, 0)
	control("resume")
	must(step())
	monitor("indexed", true, 1)
	f.exec("UPDATE organization_members SET role='owner' WHERE organization_id=$1", f.org)
	control("sync")
	must(step())
	monitor("indexed", true, 1)
	control("reindex")
	monitor("indexing", true, 1)
	calls := 0
	provider.list = func(string, string) (connectors.ListPage, error) {
		calls++
		if calls == 1 {
			return connectors.ListPage{IsTruncated: true, NextContinuationToken: "more", Objects: []connectors.Object{{Key: "new.jpg"}}}, nil
		}
		return connectors.ListPage{}, nil
	}
	must(step())
	monitor("indexing", true, 2)
	must(step())
	monitor("indexed", true, 1)
	provider.list = func(string, string) (connectors.ListPage, error) {
		return connectors.ListPage{}, connectors.ErrCategoryQuota
	}
	control("retry")
	if !errors.Is(step(), connectors.ErrCategoryQuota) {
		t.Fatal("retry did not force due")
	}
	monitor("warning", true, 1)
	provider.list = func(string, string) (connectors.ListPage, error) {
		t.Fatal("bypassed quota")
		return connectors.ListPage{}, nil
	}
	for _, action := range []string{"pause", "resume", "sync", "retry", "reindex"} {
		control(action)
		must(step())
	}
	var history struct {
		Data     []categoryCommand
		Metadata struct{ Total int }
	}
	request(f.ws, "history?account_id="+id.String(), "", 200, &history)
	if history.Metadata.Total != 14 || history.Data[0].Action != "reindex" || history.Data[5].Action != "warning" {
		t.Fatal(history)
	}
	request(f.other, "history?account_id="+id.String(), "", 200, &history)
	if history.Metadata.Total != 0 {
		t.Fatal(history)
	}
	f.exec("INSERT INTO category_history(account_id,workspace_id,action) SELECT $1,$2,'sync' FROM generate_series(1,200)", id, f.ws)
	control("pause")
	f.exec("UPDATE organization_members SET role='member' WHERE organization_id=$1", f.org)
	request(f.ws, "history?page=10", "", 200, &history)
	if history.Metadata.Total != 200 || len(history.Data) != 20 {
		t.Fatal(history)
	}
	request(f.ws, "history?page=11", "", 200, &history)
	if history.Metadata.Total != 200 || len(history.Data) != 0 {
		t.Fatal(history)
	}
}
