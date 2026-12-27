package connectors

import (
	"encoding/json"
	"errors"
	"net/url"
	"strings"
	"time"
	"unicode"
)

func toolsFilter(q Tools704Request) (string, error) {
	parts := []string{"trashed = false"}
	for _, v := range []string{q.Name, q.Text, q.Owner} {
		if len(v) > 500 || strings.IndexFunc(v, unicode.IsControl) >= 0 {
			return "", ErrInvalidPath
		}
	}
	if q.Name != "" {
		parts = append(parts, "name contains "+driveQuote(q.Name))
	}
	if q.Text != "" {
		parts = append(parts, "fullText contains "+driveQuote(q.Text))
	}
	if q.Owner != "" {
		parts = append(parts, driveQuote(q.Owner)+" in owners")
	}
	if q.Starred != "" {
		if q.Starred != "true" {
			return "", ErrInvalidPath
		}
		parts = append(parts, "starred = true")
	}
	if q.Kind != "" {
		switch q.Kind {
		case "document", "spreadsheet", "presentation", "folder":
			parts = append(parts, "mimeType = "+driveQuote(native704+q.Kind))
		case "pdf":
			parts = append(parts, "mimeType = 'application/pdf'")
		case "image", "video", "audio":
			parts = append(parts, "mimeType contains "+driveQuote(q.Kind+"/"))
		default:
			return "", ErrInvalidPath
		}
	}
	for _, d := range []struct{ date, op string }{{q.After, ">="}, {q.Before, "<"}} {
		if d.date == "" {
			continue
		}
		t, err := time.Parse(time.DateOnly, d.date)
		if err != nil {
			return "", ErrInvalidPath
		}
		parts = append(parts, "modifiedTime "+d.op+" "+driveQuote(t.Format(time.RFC3339)))
	}
	if q.Before != "" && q.After >= q.Before {
		return "", ErrInvalidPath
	}
	return strings.Join(parts, " and "), nil
}
func (s *toolSession) search(q Tools704Request) (any, error) {
	filter, err := toolsFilter(q)
	if err != nil {
		return nil, err
	}
	var page struct {
		Files   []toolFile `json:"files"`
		Next    string     `json:"nextPageToken"`
		Partial bool       `json:"incompleteSearch"`
	}
	params := url.Values{"q": {filter}, "spaces": {"drive"}, "pageSize": {"20"}, "orderBy": {"modifiedTime desc"}, "fields": {"nextPageToken,incompleteSearch,files(" + toolFields + ")"}}
	if q.Text != "" {
		params.Del("orderBy")
	}
	if q.Token != "" {
		params.Set("pageToken", q.Token)
	}
	if err = s.read("/files", params, &page); err != nil {
		return nil, err
	}
	files := make([]toolFile, 0, len(page.Files))
	for _, file := range page.Files {
		err = s.verify(file)
		if errors.Is(err, ErrDenied) || errors.Is(err, ErrMissing) {
			continue
		}
		if err != nil {
			return nil, err
		}
		files = append(files, file)
	}
	page.Files = files
	return page, nil
}

// Request one item, never a subtree. Project only the action kind and time,
// omitting other targets, parent names, permissions and actor identifiers.
func (s *toolSession) activity(id, token string) (any, error) {
	body, _ := json.Marshal(map[string]any{"itemName": "items/" + id, "pageSize": 25, "pageToken": token, "consolidationStrategy": map[string]any{"none": struct{}{}}})
	var page struct {
		Activities []struct {
			PrimaryActionDetail map[string]json.RawMessage
			Timestamp           string
			TimeRange           struct{ StartTime, EndTime string }
			Targets             []struct{ DriveItem struct{ Name string } }
		}
		NextPageToken string
	}
	_, err := s.request("POST", "https://driveactivity.googleapis.com/v2/activity:query", body, "application/json", "", &page, 2<<20)
	if err != nil {
		return nil, err
	}
	type event struct {
		Action string `json:"action"`
		Time   string `json:"time"`
	}
	events := []event{}
	for _, a := range page.Activities {
		if len(a.Targets) != 1 || a.Targets[0].DriveItem.Name != "items/"+id {
			continue
		}
		stamp := a.Timestamp
		if stamp == "" {
			stamp = a.TimeRange.EndTime
		}
		if stamp == "" {
			stamp = a.TimeRange.StartTime
		}
		if stamp == "" || len(a.PrimaryActionDetail) != 1 {
			continue
		}
		for kind := range a.PrimaryActionDetail {
			events = append(events, event{kind, stamp})
		}
	}
	return map[string]any{"events": events, "nextPageToken": page.NextPageToken}, nil
}
