// SPDX-License-Identifier: Apache-2.0
package sessaocli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/Cialai/cialai/packages/tunnel-core/internal/studiosession"
)

type dirInfo struct{ os.FileInfo }

func (dirInfo) IsDir() bool { return true }

type fileInfo struct{ os.FileInfo }

func (fileInfo) IsDir() bool { return false }

func cli(call Caller) (CLI, *bytes.Buffer, *bytes.Buffer) {
	out, errout := &bytes.Buffer{}, &bytes.Buffer{}
	stat := func(path string) (os.FileInfo, error) {
		switch path {
		case "/repo":
			return dirInfo{}, nil
		case "/repo/file":
			return fileInfo{}, nil
		}
		return nil, os.ErrNotExist
	}
	return CLI{Call: call, Out: out, Err: errout, Stat: stat}, out, errout
}

func TestOpenSendsTheRequestWithCommandAfterDoubleDash(t *testing.T) {
	var method string
	var sent studiosession.Request
	c, out, _ := cli(func(_ context.Context, m string, p json.RawMessage) (json.RawMessage, error) {
		method = m
		if err := json.Unmarshal(p, &sent); err != nil {
			t.Fatal(err)
		}
		return json.RawMessage(`{"delivered":true}`), nil
	})
	code := c.Run(context.Background(), []string{"abrir", "--chave", "DEV-2236", "--pasta", "/repo/", "--subtitulo", "Exportação", "--icone", "rocket", "--",
		"wr-claude", "--permission-mode", "plan", "--settings", `{"a": "b c"}`, "Card DEV-2236 do Pipeline"})
	if code != 0 {
		t.Fatalf("code %d", code)
	}
	if method != studiosession.Method {
		t.Fatalf("method %q", method)
	}
	if sent.Key != "DEV-2236" || sent.Name != "DEV-2236" || sent.Cwd != "/repo" || sent.Subtitle != "Exportação" || sent.Icon != "rocket" {
		t.Fatalf("request %+v", sent)
	}
	if len(sent.Argv) != 6 || sent.Argv[4] != `{"a": "b c"}` || sent.Argv[5] != "Card DEV-2236 do Pipeline" {
		t.Fatalf("argv kept as separate words: %q", sent.Argv)
	}
	if !strings.Contains(out.String(), "DEV-2236") {
		t.Fatalf("output %q", out.String())
	}
}

func TestOptionsAfterDoubleDashBelongToTheCommand(t *testing.T) {
	var sent studiosession.Request
	c, _, _ := cli(func(_ context.Context, _ string, p json.RawMessage) (json.RawMessage, error) {
		_ = json.Unmarshal(p, &sent)
		return nil, nil
	})
	if code := c.Run(context.Background(), []string{"abrir", "--chave", "A", "--pasta", "/repo", "--", "--nome", "x"}); code != 0 {
		t.Fatalf("code %d", code)
	}
	if sent.Name != "A" || len(sent.Argv) != 2 || sent.Argv[0] != "--nome" {
		t.Fatalf("request %+v", sent)
	}
}

func TestUsageErrorsNeverCallTheStudio(t *testing.T) {
	called := false
	c, _, errout := cli(func(context.Context, string, json.RawMessage) (json.RawMessage, error) {
		called = true
		return nil, nil
	})
	cases := [][]string{
		{},
		{"listar"},
		{"abrir", "--pasta", "/repo"},
		{"abrir", "--chave", "DEV-1"},
		{"abrir", "--chave", "DEV 1", "--pasta", "/repo"},
		{"abrir", "--chave", "DEV-1", "--pasta", "/nao/existe"},
		{"abrir", "--chave", "DEV-1", "--pasta", "/repo/file"},
		{"abrir", "--chave", "DEV-1", "--pasta", "/repo", "--outra", "x"},
		{"abrir", "--chave", "DEV-1", "--chave", "DEV-2", "--pasta", "/repo"},
		{"abrir", "--chave", "DEV-1", "--pasta", "/repo", "--nome"},
		{"abrir", "--chave", "DEV-1", "--pasta", "/repo", "--", "echo", "a\nb"},
	}
	for _, args := range cases {
		if code := c.Run(context.Background(), args); code != ExitUsage {
			t.Errorf("%q: code %d, want %d", args, code, ExitUsage)
		}
	}
	if called {
		t.Fatal("an invalid request reached the studio")
	}
	if errout.Len() == 0 {
		t.Fatal("no message")
	}
}

func TestClosedStudioExitsWith120(t *testing.T) {
	c, _, errout := cli(func(context.Context, string, json.RawMessage) (json.RawMessage, error) {
		return nil, errors.New("dial unix: no such file")
	})
	if code := c.Run(context.Background(), []string{"abrir", "--chave", "DEV-1", "--pasta", "/repo"}); code != ExitClosed {
		t.Fatalf("code %d", code)
	}
	if !strings.Contains(errout.String(), "não está aberto") {
		t.Fatalf("message %q", errout.String())
	}
}

func TestJSONMode(t *testing.T) {
	c, out, _ := cli(func(context.Context, string, json.RawMessage) (json.RawMessage, error) { return nil, nil })
	if code := c.Run(context.Background(), []string{"abrir", "--json", "--chave", "DEV-1", "--pasta", "/repo"}); code != 0 {
		t.Fatalf("code %d", code)
	}
	var reply map[string]any
	if err := json.Unmarshal(out.Bytes(), &reply); err != nil || reply["delivered"] != true || reply["key"] != "DEV-1" {
		t.Fatalf("reply %q", out.String())
	}
	out.Reset()
	if code := c.Run(context.Background(), []string{"abrir", "--json", "--chave", "x y", "--pasta", "/repo"}); code != ExitUsage {
		t.Fatalf("code %d", code)
	}
	if !strings.Contains(out.String(), `"code":125`) {
		t.Fatalf("reply %q", out.String())
	}
}

func TestTheCallHasADeadline(t *testing.T) {
	c, _, _ := cli(func(ctx context.Context, _ string, _ json.RawMessage) (json.RawMessage, error) {
		deadline, ok := ctx.Deadline()
		if !ok || time.Until(deadline) > 11*time.Second {
			t.Fatal("no short deadline")
		}
		return nil, nil
	})
	c.Run(context.Background(), []string{"abrir", "--chave", "DEV-1", "--pasta", "/repo"})
}

func TestWriteSendsOneLineToTheSession(t *testing.T) {
	var method string
	var sent studiosession.WriteRequest
	c, out, _ := cli(func(_ context.Context, m string, p json.RawMessage) (json.RawMessage, error) {
		method = m
		if err := json.Unmarshal(p, &sent); err != nil {
			t.Fatal(err)
		}
		return json.RawMessage(`{"delivered":true}`), nil
	})
	text := "[painel:decisao:7f] Ajustes pedidos no painel: faltou o export. Rode taskctl decisao."
	if code := c.Run(context.Background(), []string{"escrever", "--chave", "DEV-2236", "--texto", text}); code != 0 {
		t.Fatalf("code %d", code)
	}
	if method != studiosession.WriteMethod || sent.Key != "DEV-2236" || sent.Text != text {
		t.Fatalf("method %q request %+v", method, sent)
	}
	if !strings.Contains(out.String(), "DEV-2236") {
		t.Fatalf("output %q", out.String())
	}
}

func TestWriteRefusesLineBreaksAndControlBeforeCalling(t *testing.T) {
	called := false
	c, _, errout := cli(func(context.Context, string, json.RawMessage) (json.RawMessage, error) {
		called = true
		return nil, nil
	})
	for _, args := range [][]string{
		{"escrever", "--chave", "A", "--texto", "ls\nrm -rf ~"},
		{"escrever", "--chave", "A", "--texto", "\x1b[201~"},
		{"escrever", "--chave", "A"},
		{"escrever", "--chave", "A", "--texto", "oi", "--pasta", "/repo"},
	} {
		if code := c.Run(context.Background(), args); code != ExitUsage {
			t.Errorf("%q: code %d", args, code)
		}
	}
	if called {
		t.Fatal("an invalid write reached the studio")
	}
	if !strings.Contains(errout.String(), "uso:") {
		t.Fatalf("usage not shown: %q", errout.String())
	}
}

func TestWriteWithTheStudioClosed(t *testing.T) {
	c, out, _ := cli(func(context.Context, string, json.RawMessage) (json.RawMessage, error) {
		return nil, errors.New("dial: no such file")
	})
	if code := c.Run(context.Background(), []string{"escrever", "--chave", "A", "--texto", "oi", "--json"}); code != ExitClosed {
		t.Fatalf("code %d", code)
	}
	if !strings.Contains(out.String(), `"code":120`) {
		t.Fatalf("json %q", out.String())
	}
}

func TestAnOlderStudioIsNotReportedAsClosed(t *testing.T) {
	c, _, errout := cli(func(context.Context, string, json.RawMessage) (json.RawMessage, error) {
		return nil, errors.New("method not allowed")
	})
	if code := c.Run(context.Background(), []string{"escrever", "--chave", "A", "--texto", "oi"}); code != ExitOutdated {
		t.Fatalf("code %d", code)
	}
	if !strings.Contains(errout.String(), "Feche e abra o Cialai") {
		t.Fatalf("message %q", errout.String())
	}
}
