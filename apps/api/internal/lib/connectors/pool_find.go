package connectors

import (
	"context"
	"fmt"
	"slices"
)

var (
	// ErrNoSuchUpload means the multipart upload ID is unknown or finished.
	ErrNoSuchUpload = fmt.Errorf("multipart upload: %w", ErrMissing)
	// ErrInvalidPart means a listed part is missing, changed or out of order.
	ErrInvalidPart = fmt.Errorf("multipart part: %w", ErrInvalidPath)
)

// PoolFindSource looks up one name instead of listing a whole pool folder.
type PoolFindSource interface {
	PoolFind(ctx context.Context, folderID, name string) ([]PoolFile, error)
}

// PoolFind returns every file and folder with exactly this name. An incomplete
// answer is an error, because absence would prove nothing.
func (c *gdriveConnector) PoolFind(ctx context.Context, folderID, name string) ([]PoolFile, error) {
	client, err := c.poolClient(ctx)
	if err != nil {
		return nil, err
	}
	folder, err := c.poolFolder(ctx, client, folderID)
	if err != nil {
		return nil, poolError(ctx, err)
	}
	if !folder.CanListChildren {
		return nil, ErrDenied
	}
	page, err := c.poolFiles(ctx, client, "name = "+driveQuote(name)+" and "+driveQuote(folderID)+" in parents and mimeType != "+driveQuote(shortcutMime), "name", "",
		func(f poolMetadata) bool { return slices.Equal(f.Parents, []string{folderID}) })
	if err != nil {
		return nil, poolError(ctx, err)
	}
	if page.Partial || page.Next != "" {
		return nil, ErrPoolUnavailable
	}
	// Google compares names without case.
	return slices.DeleteFunc(page.Items, func(f PoolFile) bool { return f.Name != name }), nil
}
