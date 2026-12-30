package s3gateway

import (
	"context"
	"testing"

	"cloudrive/api/internal/models"
	"cloudrive/api/internal/repositories"

	"github.com/google/uuid"
)

type manyBuckets struct{ S3BucketRepo }

func (manyBuckets) ListByWorkspace(_ context.Context, _ uuid.UUID, p repositories.ListParams) ([]models.S3Bucket, error) {
	return make([]models.S3Bucket, min(p.Limit, 250)), nil
}

func TestBucketsByWorkspaceListsAll(t *testing.T) {
	got, err := RepoAdapter{S3Buckets: manyBuckets{}}.BucketsByWorkspace(t.Context(), uuid.Nil)
	if err != nil || len(got) != 250 {
		t.Fatal(len(got), err)
	}
}
