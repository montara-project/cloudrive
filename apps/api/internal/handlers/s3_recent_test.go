package handlers

import (
	"context"
	"strconv"
	"testing"
	"time"

	"cloudrive/api/internal/dtos"
	"cloudrive/api/internal/lib/connectors"
	"cloudrive/api/internal/models"
)

type recentSource struct {
	connectors.Connector
	list func(prefix, token string) connectors.ListPage
}

func (s recentSource) ListObjects(_ context.Context, prefix, _, token string, _ int) (connectors.ListPage, error) {
	return s.list(prefix, token), nil
}

func TestRecentPagination(t *testing.T) {
	source := recentSource{list: func(prefix, token string) connectors.ListPage {
		if prefix != "docs/" {
			t.Fatalf("prefix %q", prefix)
		}
		switch token {
		case "":
			return connectors.ListPage{Objects: []connectors.Object{{Key: "docs/b"}, {Key: "docs/a"}, {Key: "docs2/secret"}, {Key: "docs/dir/"}, {Key: "docs/"}}, IsTruncated: true, NextContinuationToken: "more"}
		case "more":
			return connectors.ListPage{Objects: []connectors.Object{{Key: "docs/sub/latest", LastModified: time.Unix(10, 0)}}}
		default:
			t.Fatalf("token %q", token)
		}
		return connectors.ListPage{}
	}}
	for _, tc := range []struct {
		offset, limit, wantLimit int
		key                      string
	}{
		{0, 0, 20, "sub/latest"}, {1, 1, 1, "a"}, {2, 200, 100, "b"}, {4, 100, 100, ""},
	} {
		q := dtos.ListQuery{Offset: tc.offset, Limit: tc.limit}
		q.Clamp()
		listing, err := listRecent(t.Context(), source, models.S3Bucket{RootPrefix: "/docs"}, "s3_compatible", q)
		if err != nil {
			t.Fatal(err)
		}
		files, meta := listing.page(q)
		if meta["total"] != 3 || meta["offset"] != tc.offset || meta["limit"] != tc.wantLimit || len(files) != max(0, min(3-tc.offset, tc.wantLimit)) || files == nil || len(files) > 0 && files[0].Key != tc.key {
			t.Fatalf("%+v: %+v %+v", tc, files, meta)
		}
	}
}
func TestRecentRepeatedToken(t *testing.T) {
	source := recentSource{list: func(_, _ string) connectors.ListPage {
		return connectors.ListPage{IsTruncated: true, NextContinuationToken: "same"}
	}}
	if _, err := listRecent(t.Context(), source, models.S3Bucket{}, "", dtos.ListQuery{Limit: 1}); err == nil {
		t.Fatal("accepted repeated token")
	}
}

func TestRecentBoundedScan(t *testing.T) {
	calls := 0
	source := recentSource{list: func(prefix, token string) connectors.ListPage {
		calls++
		if calls > recentPageLimit || prefix != "docs/" {
			t.Fatalf("page %d prefix %s", calls, prefix)
		}
		return connectors.ListPage{Objects: []connectors.Object{{Key: prefix + strconv.Itoa(calls), LastModified: time.Unix(int64(calls), 0)}}, IsTruncated: true, NextContinuationToken: strconv.Itoa(calls)}
	}}
	q := dtos.ListQuery{Limit: 1, Offset: 1}
	listing, err := listRecent(t.Context(), source, models.S3Bucket{RootPrefix: "/docs"}, "s3_compatible", q)
	files, meta := listing.page(q)
	if err != nil || calls != recentPageLimit || meta["partial_buckets"] != 1 || meta["total"] != recentPageLimit || len(files) != 1 || files[0].Key != strconv.Itoa(calls-1) {
		t.Fatal(err, calls, meta, files)
	}
}
