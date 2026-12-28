package connectors

import (
	"context"
	"encoding"
	"encoding/hex"
	"hash"
	"io"
	"time"
)

const (
	moverChunk = 8 << 20
	moverIdle  = 2 * time.Minute
)

type moverBody = io.ReadCloser

// moverStream reads the source in order and hashes every byte once. The hash
// position is saved, so a resumed copy still has the MD5 of the whole file.
type moverStream struct {
	ctx  context.Context
	f    *MoverFile
	src  moverEnd
	n    moverStat
	hash hash.Hash
	pos  int64
	body io.ReadCloser
	stop context.CancelFunc
}

func (s *moverStream) restore(cp moverCheckpoint) {
	if cp.Offset > 0 && cp.Offset <= s.n.Size && s.hash.(encoding.BinaryUnmarshaler).UnmarshalBinary(cp.Hash) == nil {
		s.pos = cp.Offset
		return
	}
	s.hash.Reset()
}

// mark records the hash position in a checkpoint.
func (s *moverStream) mark(cp *moverCheckpoint) {
	cp.Offset = s.pos
	cp.Hash, _ = s.hash.(encoding.BinaryMarshaler).MarshalBinary()
	if s.pos == s.n.Size {
		cp.Sum = s.sum()
	}
}

func (s *moverStream) sum() string { return hex.EncodeToString(s.hash.Sum(nil)) }

func (s *moverStream) close() {
	if s.body != nil {
		s.stop()
		s.body.Close()
		s.body = nil
	}
}

func (s *moverStream) read(buf []byte) error {
	for len(buf) > 0 {
		if err := s.ctx.Err(); err != nil {
			return err
		}
		part := buf[:min(len(buf), 256<<10)]
		if err := s.f.Throttle(s.ctx, len(part)); err != nil {
			return err
		}
		if s.body == nil {
			ctx, cancel := context.WithCancel(s.ctx)
			body, err := s.src.open(ctx, s.n, s.pos)
			if err != nil {
				cancel()
				return err
			}
			s.body, s.stop = body, cancel
		}
		// A stalled connection must not hold the copy forever.
		idle := time.AfterFunc(moverIdle, s.stop)
		n, err := io.ReadFull(s.body, part)
		idle.Stop()
		s.hash.Write(part[:n])
		s.pos += int64(n)
		if err != nil {
			s.close()
			if s.ctx.Err() != nil {
				return s.ctx.Err()
			}
			return errMoverUnavailable
		}
		buf = buf[n:]
	}
	return nil
}

// seek hashes forward to offset. A target behind the hash starts over.
func (s *moverStream) seek(offset int64) error {
	if s.pos > offset {
		s.close()
		s.hash.Reset()
		s.pos = 0
	}
	buf := make([]byte, min(offset-s.pos, 256<<10))
	for s.pos < offset {
		if err := s.read(buf[:min(offset-s.pos, int64(len(buf)))]); err != nil {
			return err
		}
	}
	return nil
}
