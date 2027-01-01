package handlers

import (
	"context"
	"io"
	"net/url"

	"cloudrive/api/internal/lib/connectors"
	"github.com/gofiber/fiber/v3"
)

// virtualDrive lets the Drive media sender read a pool. The stat is a database
// lookup, so a seek still opens one provider file.
type virtualDrive struct{ connectors.Connector }

func (v virtualDrive) Drive(ctx context.Context, op connectors.DriveOperation) (io.ReadCloser, connectors.Object, error) {
	if op.Range == "" {
		return v.GetObject(ctx, op.Key)
	}
	obj, err := v.StatObject(ctx, op.Key)
	if err != nil {
		return nil, obj, err
	}
	start, end, ok := connectors.MediaRange(op.Range, obj.Size)
	if !ok {
		return nil, obj, connectors.ErrRangeNotSatisfiable
	}
	return connectors.ReadRange(ctx, v.Connector, op.Key, start, end, obj.Size)
}

// MediaURL signs one pool file; the stream itself checks the access again.
func (h *virtualAPI) MediaURL(c fiber.Ctx) error {
	ws, err := h.reader(c)
	if err != nil {
		return err
	}
	user, err := currentUser(c)
	if err != nil {
		return err
	}
	id, err := pathID(c, "poolId", "Invalid pool id")
	if err != nil {
		return err
	}
	key, err := virtualQueryKey(c)
	if err != nil {
		return err
	}
	if !mediaExtension(key) {
		return driveError(connectors.ErrInvalidPath)
	}
	return sendMediaURL(c, h.app.Config.App.Secret, user, "/v1/workspaces/"+ws.String()+"/virtual-pools/"+id.String()+"/media", url.Values{
		"key": {key}, "preview": {"true"}, "stream": {"true"},
	})
}
