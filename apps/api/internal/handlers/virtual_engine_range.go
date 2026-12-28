package handlers

import (
	"context"
	"io"

	"cloudrive/api/internal/lib/connectors"
)

// GetObjectRange opens the blob that holds start and reads on from there.
func (e *virtualEngine) GetObjectRange(ctx context.Context, key string, start, end, size int64) (io.ReadCloser, connectors.Object, error) {
	if err := virtualKey(key); err != nil {
		return nil, connectors.Object{}, err
	}
	o, err := e.find(ctx, e.app.DB, key)
	if err != nil {
		return nil, connectors.Object{}, err
	}
	if o.Size != size || start >= size { // replaced since the caller looked
		return nil, connectors.Object{}, connectors.ErrPoolUnavailable
	}
	r, err := e.pieces(ctx, o)
	if err != nil {
		return nil, connectors.Object{}, err
	}
	for r.skip = start; r.skip >= r.pieces[0].size; r.pieces = r.pieces[1:] {
		r.skip -= r.pieces[0].size
	}
	if err := r.next(); err != nil {
		return nil, connectors.Object{}, err
	}
	return r, o.Object, nil
}
