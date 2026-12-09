//go:build !windows

package brotoexec

import (
	"errors"
	"os"
	"sync"
	"syscall"

	"golang.org/x/sys/unix"
)

// Some filesystems have no flock: the shared storage of Android answers
// ENOSYS. There the lock holds inside this process, which is the only Broto
// writing on that device, instead of refusing every upload.
var (
	processLocksMu sync.Mutex
	processLocks   = map[[2]uint64]bool{}
)

func lockTransfer(f *os.File) (func(), error) {
	err := unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB)
	if err == nil {
		return func() { _ = unix.Flock(int(f.Fd()), unix.LOCK_UN) }, nil
	}
	if errors.Is(err, unix.ENOSYS) || errors.Is(err, unix.EOPNOTSUPP) || errors.Is(err, unix.ENOLCK) {
		return lockInProcess(f)
	}
	return nil, err
}

func lockInProcess(f *os.File) (func(), error) {
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return nil, errors.New("file identity unavailable")
	}
	key := [2]uint64{uint64(st.Dev), uint64(st.Ino)}
	processLocksMu.Lock()
	defer processLocksMu.Unlock()
	if processLocks[key] {
		return nil, unix.EWOULDBLOCK
	}
	processLocks[key] = true
	return func() {
		processLocksMu.Lock()
		delete(processLocks, key)
		processLocksMu.Unlock()
	}, nil
}
