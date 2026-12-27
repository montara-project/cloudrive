package handlers

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"testing"
	"testing/synctest"
	"time"

	"cloudrive/api/internal/app"
	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

func TestCategoryTypes(t *testing.T) {
	raw, err := os.ReadFile("testdata/categories.json")
	if err != nil {
		t.Fatal(err)
	}
	var rows []struct{ Name, MIME, Category string }
	if err := json.Unmarshal(raw, &rows); err != nil {
		t.Fatal(err)
	}
	for _, row := range rows {
		if got := fileCategory(row.Name, row.MIME); got != row.Category || !validCategory(got) {
			t.Errorf("%+v got %s", row, got)
		}
	}
}

func TestCategoryDeadline(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		release := make(chan struct{})
		defer close(release)
		h := s3GatewayHandler{app: &app.Application{Connectors: &connectors.Registry{Credentials: func(context.Context, uuid.UUID) ([]byte, error) { <-release; return nil, io.EOF }}}}
		start := time.Now()
		page := h.categoryRead(t.Context(), categoryOwner{}, accountWithProvider{}, categoryDir{})
		if failReason(page.err) != "timeout" || time.Since(start) != 5*time.Second {
			t.Fatal(page.err)
		}
	})
}

func TestCategoryTraversal(t *testing.T) {
	dir := categoryDir{prefix: "a/"}
	p := categoryPosition{pending: []categoryDir{dir}}
	if !p.advance(dir, categoryPage{dirs: []string{"a/../", "a/b/", "a/b/c/", "outside/", "a/\\bad/"}, token: "more"}) || len(p.pending) != 2 || p.pending[0].token != "more" || p.pending[1].prefix != "a/b/" {
		t.Fatal(p)
	}
}

func TestCategoryOwnerIsolation(t *testing.T) {
	var s categoryCursors
	a, b := categoryOwner{uuid.New(), uuid.New()}, categoryOwner{uuid.New(), uuid.New()}
	var scope [32]byte
	key := s.save(a, scope, categoryPosition{account: 3})
	for range 1024 {
		s.save(b, scope, categoryPosition{})
	}
	if pos, ok := s.load(key, scope); !ok || pos.account != 3 {
		t.Fatal("foreign requests evicted cursor")
	}
	if !s.reserve(b) || !s.reserve(b) || s.reserve(b) || !s.reserve(a) {
		t.Fatal("slot isolation")
	}
	s.release(b)
	if !s.reserve(b) {
		t.Fatal("slot not released")
	}
}
