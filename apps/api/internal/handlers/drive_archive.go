package handlers

import (
	"archive/tar"
	"bytes"
	"compress/bzip2"
	"compress/gzip"
	"errors"
	"fmt"
	"io"
	"strings"
	"unicode/utf8"
)

const packedTextFormats = "tar gz tgz bz2 tbz tbz2"
const archiveInputLimit = 12 << 20
const archiveTextLimit = 2 << 20

var errPreviewArchive = errors.New("invalid or oversized archive")

func archivePreviewType(ext string, b []byte) (string, int64) {
	switch ext {
	case "tar":
		if len(b) < 512 || string(b[257:262]) != "ustar" {
			return "", 0
		}
	case "gz", "tgz":
		if !bytes.HasPrefix(b, []byte{31, 139, 8}) {
			return "", 0
		}
	case "bz2", "tbz", "tbz2":
		if !bytes.HasPrefix(b, []byte("BZh")) {
			return "", 0
		}
	default:
		return "", 0
	}
	return "text/plain", archiveInputLimit
}

// Return only a text index or the UTF-8 payload of a single compressed text
// file. Never resolve archive paths, expand nested files or follow links.
func archiveListing(name string, input io.Reader) ([]byte, error) {
	raw := &io.LimitedReader{R: input, N: archiveInputLimit + 1}
	var content io.Reader = raw
	ext := extension(name)
	switch ext {
	case "gz", "tgz":
		z, err := gzip.NewReader(raw)
		if err != nil {
			return nil, err
		}
		defer z.Close()
		content = z
	case "bz2", "tbz", "tbz2":
		content = bzip2.NewReader(raw)
	}
	if (ext == "gz" || ext == "bz2") && !strings.HasSuffix(strings.ToLower(name), ".tar."+ext) {
		data, err := io.ReadAll(io.LimitReader(content, archiveTextLimit+1))
		if err != nil || raw.N == 0 || len(data) > archiveTextLimit || !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
			return nil, errPreviewArchive
		}
		return data, nil
	}
	expanded := &io.LimitedReader{R: content, N: (32 << 20) + 1}
	tr := tar.NewReader(expanded)
	var listing bytes.Buffer
	listing.WriteString("Archive contents\n")
	for i := 0; ; i++ {
		h, err := tr.Next()
		if err == io.EOF {
			// Read through the gzip trailer for checksum and truncation errors.
			if _, err = io.Copy(io.Discard, expanded); err != nil || expanded.N == 0 || raw.N == 0 || i == 0 {
				return nil, errPreviewArchive
			}
			return listing.Bytes(), nil
		}
		if err != nil || i >= 2000 || len(h.Name) > 4096 {
			return nil, errPreviewArchive
		}
		fmt.Fprintf(&listing, "%d B\t%q\n", h.Size, h.Name)
		if listing.Len() > archiveTextLimit {
			return nil, errPreviewArchive
		}
	}
}
