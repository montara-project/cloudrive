package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"hash/fnv"
	"io/fs"
	"strings"
	"time"

	"cloudrive/api/internal/lib/connectors"
	"github.com/google/uuid"
)

type scanDir struct{ Prefix, Token string }
type scanCheckpoint struct {
	Stack      []scanDir
	Watermark  string
	Delta      bool
	Incomplete bool
	Excluded   bool
	Pages      int
	Rebuild    bool
	Recent     []uint64
	Ancestors  []byte
	After      time.Time `json:",omitzero"`
	Failures   int
	Folders    []byte     `json:",omitempty"`
	Seen, Last scanDigest `json:",omitzero"`
	Caught     bool       `json:",omitempty"`
	Quiet      bool       `json:",omitempty"`
	Verify     bool       `json:",omitempty"`
}

func (p *scanCheckpoint) decode(data []byte) error {
	if len(data) == 0 {
		return nil
	}
	if len(data) > 256<<10 {
		return connectors.ErrInvalidPath
	}
	if err := json.Unmarshal(data, p); err != nil {
		return err
	}
	if len(p.Ancestors) != 0 && len(p.Ancestors) != 8192 {
		return connectors.ErrInvalidPath
	}
	if len(p.Folders)%folderSlot != 0 || len(p.Folders) > folderSlots*folderSlot {
		return connectors.ErrInvalidPath
	}
	return nil
}
func (p scanCheckpoint) encode() []byte {
	data, _ := json.Marshal(p)
	return data
}

// Drive removal events omit the old parent and MIME type. Remember a
// bounded superset of ancestor IDs. A collision costs a safe rebuild,
// never a missed subtree revocation.
func (p *scanCheckpoint) ancestor(id string, add bool) bool {
	if len(p.Ancestors) == 0 {
		if !add {
			return false
		}
		p.Ancestors = make([]byte, 8192)
	}
	h := fnv.New64a()
	_, _ = h.Write([]byte(id))
	hash := h.Sum64()
	found := true
	for range 3 {
		bit := uint16(hash)
		mask := byte(1 << (bit % 8))
		if p.Ancestors[bit/8]&mask == 0 {
			found = false
		}
		if add {
			p.Ancestors[bit/8] |= mask
		}
		hash >>= 16
	}
	return found
}

func (p *scanCheckpoint) repeated(prefix, token string) bool {
	h := fnv.New64a()
	_, _ = h.Write([]byte(prefix + "\x00" + token))
	key := h.Sum64()
	for _, prior := range p.Recent {
		if prior == key {
			return true
		}
	}
	p.Recent = append(p.Recent, key)
	if len(p.Recent) > 16 {
		p.Recent = p.Recent[1:]
	}
	return false
}

func (p *scanCheckpoint) page(ctx context.Context, a accountWithProvider, conn connectors.Connector, st categoryState) (categoryBatch, error) {
	b := categoryBatch{Generation: st.Generation, Delta: p.Delta}
	if len(p.Stack) == 0 && !p.Delta {
		b.Generation = uuid.New()
	}
	if a.Provider.Slug == "google_drive" {
		source, ok := conn.(connectors.GoogleCategorySource)
		if !ok {
			return b, connectors.ErrNotSupported
		}
		token := ""
		if len(p.Stack) > 0 {
			token = p.Stack[0].Token
		}
		var page connectors.GoogleCategoryPage
		var err error
		if st.Discovery || st.DriveID != "" {
			drives, ok := conn.(connectors.GoogleDriveCategorySource)
			if !ok || !fullGoogleRoot(a) {
				return b, connectors.ErrNotSupported
			}
			if st.Discovery {
				var next string
				b.Drives, next, err = drives.CategoryDrives(ctx, token)
				if err != nil {
					return b, err
				}
				if next == "" {
					b.Complete = true
					*p = scanCheckpoint{}
				} else {
					if p.repeated("", next) {
						return b, connectors.ErrCategoryCursor
					}
					p.Stack = []scanDir{{Token: next}}
				}
				return b, nil
			}
			page, err = drives.CategoryDrive(ctx, st.DriveID, token, p.Watermark, p.Delta)
		} else {
			page, err = source.CategoryGoogle(connectors.WithCategoryFolders(connectors.WithCategoryDrives(ctx, st.Members), p.unchanged), token, p.Watermark, p.Delta)
			b.DrivesChanged, b.RemovedDrives = page.DrivesChanged, page.RemovedDrives
		}
		if err != nil {
			return b, err
		}
		if page.Next != "" && p.repeated("", page.Next) {
			return b, connectors.ErrCategoryCursor
		}
		p.Incomplete = p.Incomplete || page.Partial
		for _, id := range page.Removed {
			if p.ancestor(id, false) {
				b.Reset = true
				return b, nil
			}
		}
		// Member drive entries carry no path. Renaming a folder cannot
		// invalidate their paths. Removed ancestors still reset the stream.
		if st.DriveID != "" {
			page.ChangedFolders = nil
		}
		for _, id := range page.ChangedFolders {
			if p.ancestor(id, false) {
				b.Reset = true
				return b, nil
			}
		}
		p.record(page, b.Delta)
		b.Files = metadataEntries(page.MetadataPage, a.StorageAccount)
		b.Removed = page.Removed
		p.Watermark = page.Watermark
		p.Stack = nil
		if len(page.ChangedFolders) > 0 || page.Rescan {
			// A newly reachable folder need not generate child events.
			p.Rebuild = true
		}
		if page.Next == "" {
			p.Recent = nil
			if p.Incomplete || p.Rebuild {
				incomplete := p.Incomplete
				*p = scanCheckpoint{Ancestors: p.Ancestors}
				b.Partial = incomplete

			} else {
				p.Delta = true
				b.Complete = true
			}
		} else if !p.Delta {
			p.Stack = []scanDir{{Token: page.Next}}
		}
	} else {
		if len(p.Stack) == 0 {
			p.Verify = p.Quiet && st.Indexed && st.Generation != uuid.Nil
			if p.Verify {
				b.Generation = st.Generation
			}
		}
		pos := categoryPosition{}
		for _, d := range p.Stack {
			pos.pending = append(pos.pending, categoryDir{d.Prefix, d.Token})
		}
		if len(pos.pending) == 0 {
			pos.pending = []categoryDir{{}}
		}
		dir := pos.pending[len(pos.pending)-1]
		page := listCategoryPage(ctx, a, conn, dir)
		if page.err != nil {
			if dir.prefix == "" || (failReason(page.err) != "denied" && !errors.Is(page.err, connectors.ErrMissing) && !errors.Is(page.err, fs.ErrNotExist)) {
				return b, page.err
			}
			// Purge even earlier pages of this subtree immediately, without dropping siblings.
			b.DropPrefix = dir.prefix
			page = categoryPage{excluded: failReason(page.err) == "denied"}
		}
		p.Pages++
		p.Excluded = p.Excluded || page.excluded
		valid := page.dirs[:0]
		for _, child := range page.dirs {
			if !validDrivePath(strings.TrimSuffix(child, "/")) {
				p.Excluded = true
				continue
			}
			valid = append(valid, child)
		}
		page.dirs = valid
		b.Excluded = p.Excluded
		b.Pages = p.Pages
		b.Files = page.files
		p.Seen.add(page.files)
		if page.token != "" && p.repeated(dir.prefix, page.token) {
			return b, connectors.ErrCategoryCursor
		}
		// Never authorize a sweep after incomplete coverage, even if a
		// subsequent page in this generation succeeds.
		if pos.advance(dir, page) {
			p.Incomplete = true
		}
		p.Stack = nil
		for _, d := range pos.pending {
			p.Stack = append(p.Stack, scanDir{d.prefix, d.token})
		}
		if len(p.Stack) == 0 {
			b.Complete = !p.Incomplete
			b.Partial = p.Incomplete
			next := scanCheckpoint{}
			if b.Complete {
				if p.Verify && p.Seen != p.Last {
					// The same generation cannot tell which files are gone.
					b.Complete = false
				} else {
					next.Last = p.Seen
					next.Quiet = p.Seen == p.Last && p.Pages > 1
				}
			}
			*p = next
		}
	}
	b.Partial = b.Partial || p.Incomplete
	if b.Partial {
		b.Failure = "unavailable"
	}
	if len(p.encode()) > 255<<10 {
		return categoryBatch{}, connectors.ErrInvalidPath
	}
	return b, nil
}
