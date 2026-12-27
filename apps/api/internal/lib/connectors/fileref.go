package connectors

import (
	"context"
	"encoding/json"
	"io"
)

// FileReferences is optional. Reads must verify containment using current
// account settings and never fall back to resolving a stored file name.
type FileReferences interface {
	ResolveFile(ctx context.Context, key string) (string, error)
	ReadFile(ctx context.Context, id string, download bool) (io.ReadCloser, Object, error)
}

// FileReferenceProvider binds reads to the current account root.
type FileReferenceProvider interface {
	FileReferences(json.RawMessage) (FileReferences, error)
}
