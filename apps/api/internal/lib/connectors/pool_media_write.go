package connectors

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
)

func (c *gdriveConnector) poolMediaNameTaken(ctx context.Context, client *http.Client, parentID, name string) (bool, error) {
	if !validPoolMediaID(parentID) || !ValidPoolMediaName(name) {
		return false, ErrInvalidPath
	}
	q := url.Values{
		"q":                 {driveNameQuery(name, parentID)},
		"fields":            {"nextPageToken,incompleteSearch,files(id)"},
		"pageSize":          {"2"},
		"supportsAllDrives": {"true"},
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, driveAPI+"/files?"+q.Encode(), nil)
	if err != nil {
		return false, poolError(ctx, err)
	}
	resp, err := c.poolMediaDo(req, client)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return false, c.poolMediaRespErr(ctx, resp, "lookup")
	}
	var res struct {
		Files            []struct{ ID string }
		NextPageToken    string
		IncompleteSearch bool
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&res); err != nil {
		return false, ErrPoolUnavailable
	}
	return res.IncompleteSearch || res.NextPageToken != "" || len(res.Files) > 0, nil
}

func (c *gdriveConnector) PoolMediaNameTaken(ctx context.Context, parentID, name string) (bool, error) {
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return false, err
	}
	return c.poolMediaNameTaken(ctx, client, parentID, name)
}

func (c *gdriveConnector) poolMediaWrite(ctx context.Context, client *http.Client, method, endpoint string, q url.Values, body any, dst any, op string) error {
	var r io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		r = bytes.NewReader(data)
	}
	fullURL := driveAPI + endpoint
	if len(q) > 0 {
		fullURL += "?" + q.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, fullURL, r)
	if err != nil {
		return poolError(ctx, err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.poolMediaDo(req, client)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return c.poolMediaRespErr(ctx, resp, op)
	}
	if dst != nil {
		if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(dst); err != nil {
			return ErrPoolUnavailable
		}
	}
	return nil
}

func (c *gdriveConnector) PoolMediaCreateFolder(ctx context.Context, parentID, name string) (PoolFile, error) {
	if !validPoolMediaID(parentID) || !ValidPoolMediaName(name) {
		return PoolFile{}, ErrInvalidPath
	}
	c.edit.Lock()
	defer c.edit.Unlock()
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return PoolFile{}, err
	}
	parent, err := c.poolMediaStat(ctx, client, parentID)
	if err != nil {
		return PoolFile{}, err
	}
	if !parent.Folder || !parent.CanAddChildren {
		return PoolFile{}, ErrDenied
	}
	taken, err := c.poolMediaNameTaken(ctx, client, parentID, name)
	if err != nil {
		return PoolFile{}, err
	}
	if taken {
		return PoolFile{}, ErrCollision
	}
	var created poolMediaJSON
	err = c.poolMediaWrite(ctx, client, http.MethodPost, "/files",
		url.Values{"fields": {poolMediaFields}, "supportsAllDrives": {"true"}},
		map[string]any{"name": name, "parents": []string{parentID}, "mimeType": folderMime},
		&created, "create folder")
	if err != nil {
		return PoolFile{}, err
	}
	c.mu.Lock()
	clear(c.paths)
	c.mu.Unlock()
	if !created.valid() {
		return PoolFile{}, ErrPoolUnavailable
	}
	return created.item().PoolFile, nil
}

func (c *gdriveConnector) PoolMediaRename(ctx context.Context, expectedParent, fileID, name string) (PoolFile, error) {
	if !validPoolMediaID(fileID) || !ValidPoolMediaName(name) {
		return PoolFile{}, ErrInvalidPath
	}
	c.edit.Lock()
	defer c.edit.Unlock()
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return PoolFile{}, err
	}
	item, err := c.poolMediaStat(ctx, client, fileID)
	if err != nil {
		return PoolFile{}, err
	}
	if expectedParent == "" || item.ParentID != expectedParent {
		return PoolFile{}, ErrMissing
	}
	if !item.CanRename {
		return PoolFile{}, ErrDenied
	}
	if item.ParentID == "" {
		return PoolFile{}, ErrInvalidPath
	}
	if item.Name == name {
		return item.PoolFile, nil
	}
	taken, err := c.poolMediaNameTaken(ctx, client, item.ParentID, name)
	if err != nil {
		return PoolFile{}, err
	}
	if taken {
		return PoolFile{}, ErrCollision
	}
	var updated poolMediaJSON
	err = c.poolMediaWrite(ctx, client, http.MethodPatch, "/files/"+url.PathEscape(fileID),
		url.Values{"fields": {poolMediaFields}, "supportsAllDrives": {"true"}},
		map[string]any{"name": name},
		&updated, "rename")
	if err != nil {
		return PoolFile{}, err
	}
	c.mu.Lock()
	clear(c.paths)
	c.mu.Unlock()
	if !updated.valid() {
		return PoolFile{}, ErrPoolUnavailable
	}
	return updated.item().PoolFile, nil
}

func (c *gdriveConnector) PoolMediaMove(ctx context.Context, fileID, fromParentID, toParentID string) (PoolFile, error) {
	if !validPoolMediaID(fileID) || !validPoolMediaID(fromParentID) || !validPoolMediaID(toParentID) {
		return PoolFile{}, ErrInvalidPath
	}
	if fromParentID == toParentID || fileID == toParentID {
		return PoolFile{}, ErrInvalidPath
	}
	c.edit.Lock()
	defer c.edit.Unlock()
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return PoolFile{}, err
	}
	item, err := c.poolMediaStat(ctx, client, fileID)
	if err != nil {
		return PoolFile{}, err
	}
	if item.ParentID != fromParentID {
		return PoolFile{}, ErrMissing
	}
	if !item.CanMoveItemWithinDrive {
		return PoolFile{}, ErrDenied
	}
	dest, err := c.poolMediaStat(ctx, client, toParentID)
	if err != nil {
		return PoolFile{}, err
	}
	if !dest.Folder || !dest.CanAddChildren {
		return PoolFile{}, ErrDenied
	}
	taken, err := c.poolMediaNameTaken(ctx, client, toParentID, item.Name)
	if err != nil {
		return PoolFile{}, err
	}
	if taken {
		return PoolFile{}, ErrCollision
	}
	var updated poolMediaJSON
	err = c.poolMediaWrite(ctx, client, http.MethodPatch, "/files/"+url.PathEscape(fileID),
		url.Values{
			"addParents":        {toParentID},
			"removeParents":     {fromParentID},
			"fields":            {poolMediaFields},
			"supportsAllDrives": {"true"},
		},
		map[string]any{},
		&updated, "move")
	if err != nil {
		return PoolFile{}, err
	}
	c.mu.Lock()
	clear(c.paths)
	c.mu.Unlock()
	if !updated.valid() {
		return PoolFile{}, ErrPoolUnavailable
	}
	return updated.item().PoolFile, nil
}

func (c *gdriveConnector) PoolMediaTrash(ctx context.Context, expectedParent, fileID string) error {
	if !validPoolMediaID(fileID) {
		return ErrInvalidPath
	}
	c.edit.Lock()
	defer c.edit.Unlock()
	client, err := c.poolMediaClient(ctx)
	if err != nil {
		return err
	}
	item, err := c.poolMediaStat(ctx, client, fileID)
	if err != nil {
		return err
	}
	if expectedParent == "" || item.ParentID != expectedParent {
		return ErrMissing
	}
	if !item.CanTrash {
		return ErrDenied
	}
	err = c.poolMediaWrite(ctx, client, http.MethodPatch, "/files/"+url.PathEscape(fileID),
		url.Values{"fields": {"id,trashed"}, "supportsAllDrives": {"true"}},
		map[string]any{"trashed": true},
		nil, "trash")
	if err != nil {
		return err
	}
	c.mu.Lock()
	clear(c.paths)
	c.mu.Unlock()
	return nil
}
