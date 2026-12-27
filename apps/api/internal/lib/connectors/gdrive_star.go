package connectors

import "context"

type StarSetter interface {
	SetStar(context.Context, string, string, bool) error
}

func (c *gdriveConnector) SetStar(ctx context.Context, key, id string, starred bool) error {
	action := "unstar"
	if starred {
		action = "star"
	}
	return c.Change701(ctx, nil, File701Change{ID: id, Key: key, Action: action})
}
