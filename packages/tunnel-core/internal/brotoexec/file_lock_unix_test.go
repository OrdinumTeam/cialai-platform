//go:build !windows

package brotoexec

import (
	"os"
	"path/filepath"
	"testing"
)

// The process lock stands in for flock where the filesystem lacks it.
func TestLockInProcessIsExclusiveUntilReleased(t *testing.T) {
	path := filepath.Join(t.TempDir(), "x.cialai-part.lock")
	first, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Close()
	second, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer second.Close()
	unlock, err := lockInProcess(first)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = lockInProcess(second); err == nil {
		t.Fatal("the same file was locked twice")
	}
	unlock()
	again, err := lockInProcess(second)
	if err != nil {
		t.Fatalf("lock not released: %v", err)
	}
	again()
}
