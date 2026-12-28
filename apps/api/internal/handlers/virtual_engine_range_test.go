package handlers

import (
	"io"
	"strings"
	"testing"

	"cloudrive/api/internal/lib/connectors"
)

func TestVirtualEngineRangePostgres(t *testing.T) {
	f := setupEngine(t)
	ctx, key := t.Context(), "big"
	up, err := f.CreateMultipartUpload(ctx, key, "")
	if err != nil {
		t.Fatal(err)
	}
	var parts []connectors.CompletedPart
	const whole = "0123456789"
	for i, s := range []string{"012", "3456", "789"} {
		etag, err := f.UploadPart(ctx, key, up.UploadID, i+1, strings.NewReader(s), int64(len(s)))
		if err != nil {
			t.Fatal(err)
		}
		parts = append(parts, connectors.CompletedPart{PartNumber: i + 1, ETag: etag})
	}
	if _, err = f.CompleteMultipartUpload(ctx, key, up.UploadID, parts); err != nil {
		t.Fatal(err)
	}
	for start := range whole {
		for end := start; end < len(whole); end++ {
			r, _, err := connectors.ReadRange(ctx, f.virtualEngine, key, int64(start), int64(end), int64(len(whole)))
			if err != nil {
				t.Fatal(start, end, err)
			}
			got, err := io.ReadAll(r)
			r.Close()
			if err != nil || string(got) != whole[start:end+1] {
				t.Fatalf("%d-%d: %q %v", start, end, got, err)
			}
		}
	}
	_, _, err = connectors.ReadRange(ctx, f.virtualEngine, key, 0, 3, 99)
	wantError(t, err, connectors.ErrPoolUnavailable)
	_, _, err = connectors.ReadRange(ctx, f.virtualEngine, "none", 0, 3, 10)
	wantError(t, err, connectors.ErrMissing)
}
