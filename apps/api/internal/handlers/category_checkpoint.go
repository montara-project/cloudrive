package handlers

import (
	"crypto/sha256"
	"encoding/binary"
	"hash/fnv"

	"cloudrive/api/internal/lib/connectors"
)

const (
	folderSlot = 12 // 4-byte ID hash, 8-byte metadata digest
	// shortcut: folders past this bound are relisted or rescanned on every
	// event, raise it if accounts with more folders rescan too often.
	folderSlots = 2048
)

func folderKey(id string) uint32 {
	h := fnv.New32a()
	_, _ = h.Write([]byte(id))
	return h.Sum32()
}

func (p *scanCheckpoint) folder(id string) []byte {
	key := folderKey(id)
	for i := 0; i < len(p.Folders); i += folderSlot {
		if binary.BigEndian.Uint32(p.Folders[i:]) == key {
			return p.Folders[i+4 : i+folderSlot]
		}
	}
	return nil
}

// The digest covers the full ID, so colliding keys only look changed.
func (p *scanCheckpoint) unchanged(id string, digest uint64) bool {
	slot := p.folder(id)
	return p.Caught && digest != 0 && slot != nil && binary.BigEndian.Uint64(slot) == digest
}

// Paths indexed at different times may have used different metadata. Zero
// that folder until everything below it has been listed again.
func (p *scanCheckpoint) remember(id string, f connectors.CategoryFolder) {
	slot := p.folder(id)
	if slot == nil {
		if len(p.Folders) < folderSlots*folderSlot {
			p.Folders = binary.BigEndian.AppendUint32(p.Folders, folderKey(id))
			p.Folders = binary.BigEndian.AppendUint64(p.Folders, f.Digest)
		}
		return
	}
	if !f.Settled && binary.BigEndian.Uint64(slot) != f.Digest {
		f.Digest = 0
	}
	binary.BigEndian.PutUint64(slot, f.Digest)
}

// record notes the folders this page relied on. A listing silently omits a
// folder that is trashed at that moment, and its restore event then looks
// unchanged. Trust digests only after a change window that ends later than
// the last listing of already indexed files.
func (p *scanCheckpoint) record(page connectors.GoogleCategoryPage, delta bool) {
	relisted := !delta
	for id, f := range page.Folders {
		relisted = relisted || f.Settled && p.ancestor(id, false)
		p.remember(id, f)
	}
	for _, id := range page.Ancestors {
		p.ancestor(id, true)
	}
	if relisted {
		p.Caught = false
	} else if page.Next == "" {
		p.Caught = true
	}
}

// scanDigest identifies a set of listed keys regardless of page boundaries.
type scanDigest struct {
	A, B  uint64
	Files int
}

func (d *scanDigest) add(files []DriveEntry) {
	for _, f := range files {
		sum := sha256.Sum256([]byte(f.Prefix + f.Name))
		d.A += binary.BigEndian.Uint64(sum[:])
		d.B += binary.BigEndian.Uint64(sum[8:])
		d.Files++
	}
}
