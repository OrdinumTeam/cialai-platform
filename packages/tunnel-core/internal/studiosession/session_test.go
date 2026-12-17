// SPDX-License-Identifier: Apache-2.0
package studiosession

import (
	"encoding/json"
	"strings"
	"testing"
)

func valid() Request {
	return Request{Key: "DEV-2236", Name: "DEV-2236", Subtitle: "Exportação dos itens", Icon: "rocket", Cwd: "/home/dev/repo", Argv: []string{"wr-claude", "--permission-mode", "plan", "Card DEV-2236"}}
}

func TestValidRequestPasses(t *testing.T) {
	if err := valid().Validate(); err != nil {
		t.Fatal(err)
	}
	minimal := Request{Key: "a", Cwd: "/"}
	if err := minimal.Validate(); err != nil {
		t.Fatalf("a request with only key and folder opens a plain shell: %v", err)
	}
}

func TestRejectsWhatTheDesktopWouldRefuse(t *testing.T) {
	cases := map[string]func(*Request){
		"key with colon, the Broto tag shape": func(r *Request) { r.Key = "broto:x:1" },
		"key with space":                      func(r *Request) { r.Key = "DEV 1" },
		"long key":                            func(r *Request) { r.Key = strings.Repeat("a", 81) },
		"relative folder":                     func(r *Request) { r.Cwd = "repo" },
		"control in name":                     func(r *Request) { r.Name = "a\x1b[2J" },
		"long subtitle":                       func(r *Request) { r.Subtitle = strings.Repeat("x", MaxSubtitle+1) },
		"bad icon":                            func(r *Request) { r.Icon = "Rocket!" },
		"newline in argument":                 func(r *Request) { r.Argv = []string{"echo", "a\nrm -rf"} },
		"carriage return in argument":         func(r *Request) { r.Argv = []string{"echo", "a\r"} },
		"empty program":                       func(r *Request) { r.Argv = []string{" ", "x"} },
		"line too long": func(r *Request) {
			r.Argv = []string{"echo", strings.Repeat("x", MaxArg), strings.Repeat("x", MaxArg), strings.Repeat("x", MaxArg), strings.Repeat("x", MaxArg)}
		},
	}
	for name, change := range cases {
		request := valid()
		change(&request)
		if request.Validate() == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestDecodeRejectsUnknownFields(t *testing.T) {
	raw, _ := json.Marshal(map[string]any{"key": "DEV-1", "cwd": "/tmp", "actor": "ai"})
	if _, err := Decode(raw); err == nil {
		t.Fatal("unknown field accepted")
	}
	raw, _ = json.Marshal(valid())
	request, err := Decode(raw)
	if err != nil || request.Key != "DEV-2236" || len(request.Argv) != 4 {
		t.Fatalf("round trip: %+v %v", request, err)
	}
}
