package auth

import (
	"context"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"io"
	"strings"
	"sync/atomic"

	"golang.org/x/crypto/argon2"
)

// Hasher does Argon2id with bounded concurrency. The semaphore also bounds memory use.
type Hasher struct {
	p        Argon2Params
	sem      chan struct{}
	rand     io.Reader
	inFlight atomic.Int32
	// MaxInFlight is the high-water mark of concurrent hashes, for tests.
	MaxInFlight atomic.Int32
	// Ops counts every Argon2 computation, including dummy work.
	Ops atomic.Int64
}

func NewHasher(p Argon2Params, n int, r io.Reader) *Hasher {
	return &Hasher{p: p, sem: make(chan struct{}, n), rand: r}
}

func (h *Hasher) acquire(ctx context.Context) error {
	select {
	case h.sem <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	n := h.inFlight.Add(1)
	for {
		m := h.MaxInFlight.Load()
		if n <= m || h.MaxInFlight.CompareAndSwap(m, n) {
			break
		}
	}
	return nil
}

func (h *Hasher) release() { h.inFlight.Add(-1); <-h.sem }

const argonKeyLen = 32

func (h *Hasher) Hash(ctx context.Context, secret string) (string, error) {
	salt := make([]byte, 16)
	if _, err := io.ReadFull(h.rand, salt); err != nil {
		return "", err
	}
	if err := h.acquire(ctx); err != nil {
		return "", err
	}
	defer h.release()
	h.Ops.Add(1)
	k := argon2.IDKey([]byte(secret), salt, h.p.Time, h.p.MemoryKiB, h.p.Threads, argonKeyLen)
	e := base64.RawStdEncoding
	return fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s", h.p.MemoryKiB, h.p.Time, h.p.Threads, e.EncodeToString(salt), e.EncodeToString(k)), nil
}

// Verify returns (false, nil) for any malformed or mismatching hash and an error only when work could
// not be done (cancelled context). Parameters come from the stored hash but are bounded by our own.
func (h *Hasher) Verify(ctx context.Context, secret, encoded string) (bool, error) {
	var m, t uint32
	var p uint8
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" || parts[2] != "v=19" {
		return false, h.burn(ctx, secret)
	}
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &m, &t, &p); err != nil ||
		m > h.p.MemoryKiB || t > h.p.Time || p > h.p.Threads || m < 8 || t < 1 || p < 1 {
		return false, h.burn(ctx, secret)
	}
	e := base64.RawStdEncoding
	salt, err1 := e.DecodeString(parts[4])
	want, err2 := e.DecodeString(parts[5])
	if err1 != nil || err2 != nil || len(want) != argonKeyLen || len(salt) < 8 {
		return false, h.burn(ctx, secret)
	}
	if err := h.acquire(ctx); err != nil {
		return false, err
	}
	defer h.release()
	h.Ops.Add(1)
	got := argon2.IDKey([]byte(secret), salt, t, m, p, argonKeyLen)
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

// burn spends comparable work so a malformed stored hash is not timing-distinguishable.
func (h *Hasher) burn(ctx context.Context, secret string) error {
	if err := h.acquire(ctx); err != nil {
		return err
	}
	defer h.release()
	h.Ops.Add(1)
	argon2.IDKey([]byte(secret), make([]byte, 16), h.p.Time, h.p.MemoryKiB, h.p.Threads, argonKeyLen)
	return nil
}
