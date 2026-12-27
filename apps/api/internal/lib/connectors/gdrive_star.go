package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/url"
)

type StarSetter interface {
	SetStar(context.Context, string, string, bool) error
}

// Re-resolve every segment and compare the stable ID before writing. A
// replacement with the same name must never receive the original file's star.
func (c *gdriveConnector) SetStar(ctx context.Context, key, id string, starred bool) error {
	c.edit.Lock()
	defer c.edit.Unlock()
	fresh := &gdriveConnector{rootFolder: c.rootFolder, tokenSrc: c.tokenSrc, paths: map[string]driveFile{}}
	client, err := fresh.client(ctx)
	if err != nil {
		return err
	}
	f, ok, err := fresh.resolve(ctx, client, key)
	if err != nil {
		return err
	}
	if !ok || id == "" || f.ID != id {
		return ErrMissing
	}
	body, _ := json.Marshal(map[string]bool{"starred": starred})
	req, err := http.NewRequestWithContext(ctx, http.MethodPatch, driveAPI+"/files/"+url.PathEscape(f.ID)+"?fields=id,starred", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return c.driveError(resp, "star")
	}
	return nil
}
