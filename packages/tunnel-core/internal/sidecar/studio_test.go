// SPDX-License-Identifier: Apache-2.0
package sidecar

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/Cialai/cialai/packages/tunnel-core/internal/rpc"
	"github.com/Cialai/cialai/packages/tunnel-core/internal/studiosession"
)

func TestStudioSessionRequestBecomesADesktopEvent(t *testing.T) {
	options, _ := testOptions(t, "")
	var output bytes.Buffer
	r := newRuntime(options, rpc.NewWriter(&output))
	defer r.close()
	raw := json.RawMessage(`{"key":"DEV-2236","name":"DEV-2236","cwd":"/repo","argv":["wr-claude","--permission-mode","plan"]}`)
	reply, err := r.hostCommand(context.Background(), studiosession.Method, raw)
	if err != nil {
		t.Fatal(err)
	}
	if reply.(map[string]any)["delivered"] != true {
		t.Fatalf("reply %v", reply)
	}
	var event struct {
		Event string                `json:"event"`
		Data  studiosession.Request `json:"data"`
	}
	if err := json.Unmarshal(output.Bytes(), &event); err != nil {
		t.Fatalf("event %q: %v", output.String(), err)
	}
	if event.Event != studiosession.Event || event.Data.Key != "DEV-2236" || len(event.Data.Argv) != 3 {
		t.Fatalf("event %+v", event)
	}
	if strings.HasPrefix(event.Event, "session.") {
		t.Fatal("session.* belongs to the phone bridge sessions")
	}
}

func TestInvalidStudioSessionRequestEmitsNothing(t *testing.T) {
	options, _ := testOptions(t, "")
	var output bytes.Buffer
	r := newRuntime(options, rpc.NewWriter(&output))
	defer r.close()
	for _, raw := range []string{`{"key":"a b","cwd":"/repo"}`, `{"key":"A","cwd":"rel"}`, `{"key":"A","cwd":"/r","argv":["x\ny"]}`, `{"key":"A","cwd":"/r","deviceId":"x"}`} {
		if _, err := r.hostCommand(context.Background(), studiosession.Method, json.RawMessage(raw)); err == nil {
			t.Errorf("%s accepted", raw)
		}
	}
	if output.Len() != 0 {
		t.Fatalf("emitted %q", output.String())
	}
}

func TestStudioWriteRequestBecomesADesktopEvent(t *testing.T) {
	options, _ := testOptions(t, "")
	var output bytes.Buffer
	r := newRuntime(options, rpc.NewWriter(&output))
	defer r.close()
	raw := json.RawMessage(`{"key":"DEV-2236","text":"[painel:decisao:1] aprovado"}`)
	if _, err := r.hostCommand(context.Background(), studiosession.WriteMethod, raw); err != nil {
		t.Fatal(err)
	}
	var event struct {
		Event string                     `json:"event"`
		Data  studiosession.WriteRequest `json:"data"`
	}
	if err := json.Unmarshal(output.Bytes(), &event); err != nil {
		t.Fatalf("event %q: %v", output.String(), err)
	}
	if event.Event != studiosession.WriteEvent || event.Data.Text != "[painel:decisao:1] aprovado" {
		t.Fatalf("event %+v", event)
	}
	output.Reset()
	for _, bad := range []string{`{"key":"A","text":"a\nb"}`, `{"key":"A","text":"x","cwd":"/"}`} {
		if _, err := r.hostCommand(context.Background(), studiosession.WriteMethod, json.RawMessage(bad)); err == nil {
			t.Errorf("%s accepted", bad)
		}
	}
	if output.Len() != 0 {
		t.Fatalf("emitted %q", output.String())
	}
}
