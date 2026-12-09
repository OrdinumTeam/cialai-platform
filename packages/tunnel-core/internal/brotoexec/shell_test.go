// SPDX-License-Identifier: Apache-2.0
package brotoexec

import "testing"

func TestDefaultUnixShellFollowsTheSystem(t *testing.T) {
	cases := map[string]string{"android": "/system/bin/sh", "Android": "/system/bin/sh", "linux": "/bin/sh", "darwin": "/bin/sh", "": "/bin/sh"}
	for goos, want := range cases {
		if got := DefaultUnixShell(goos); got != want {
			t.Fatalf("DefaultUnixShell(%q) = %q, want %q", goos, got, want)
		}
	}
}
