package handlers

import (
	"context"
	"encoding/base64"
	"strings"
	"unicode/utf8"

	"cloudrive/api/internal/lib/connectors"
)

// virtualAfter is the first string in byte order after all strings that start
// with prefix, or "" when there is none.
func virtualAfter(prefix string) string {
	for prefix != "" {
		r, n := utf8.DecodeLastRuneInString(prefix)
		prefix = prefix[:len(prefix)-n]
		switch {
		case r == 0xD7FF: // skip the surrogates
			return prefix + "\uE000"
		case r < utf8.MaxRune:
			return prefix + string(r+1)
		}
	}
	return ""
}

// ListObjects reads the index in byte order. The token is the first key of the
// next page, so files added or removed meanwhile never shift it.
func (e *virtualEngine) ListObjects(ctx context.Context, prefix, delimiter, token string, maxKeys int) (connectors.ListPage, error) {
	var page connectors.ListPage
	cursor, err := base64.RawURLEncoding.DecodeString(token)
	if err != nil || delimiter != "" && delimiter != "/" || prefix != "" && virtualKey(prefix) != nil || !utf8.Valid(cursor) || strings.Contains(string(cursor), "\x00") {
		return page, connectors.ErrInvalidPath
	}
	if maxKeys <= 0 || maxKeys > 1000 {
		maxKeys = 1000
	}
	from, end := max(prefix, string(cursor)), virtualAfter(prefix)
	for {
		left := maxKeys - len(page.Objects) - len(page.CommonPrefixes)
		batch, err := e.scan(ctx, from, end, left+1)
		if err != nil {
			return connectors.ListPage{}, err
		}
		for _, o := range batch {
			if o.Key < from { // inside the folder that was just listed
				continue
			}
			if len(page.Objects)+len(page.CommonPrefixes) == maxKeys {
				page.IsTruncated, page.NextContinuationToken = true, base64.RawURLEncoding.EncodeToString([]byte(from))
				return page, nil
			}
			if folder, _, ok := strings.Cut(o.Key[len(prefix):], "/"); ok && delimiter != "" {
				folder = prefix + folder + "/"
				page.CommonPrefixes = append(page.CommonPrefixes, folder)
				from = virtualAfter(folder)
				continue
			}
			page.Objects = append(page.Objects, o)
			from = o.Key + "\x01" // keys hold no control characters
		}
		if len(batch) <= left {
			return page, nil
		}
	}
}

func (e *virtualEngine) scan(ctx context.Context, from, end string, limit int) ([]connectors.Object, error) {
	rows, err := e.app.DB.QueryContext(ctx, "SELECT "+virtualObjectColumns+` FROM virtual_objects
 WHERE pool_id=$1 AND key>=$2 AND ($3='' OR key<$3) ORDER BY key LIMIT $4`, e.pool, from, end, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []connectors.Object
	for rows.Next() {
		o, err := scanVirtualObject(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, o.Object)
	}
	return list, rows.Err()
}
