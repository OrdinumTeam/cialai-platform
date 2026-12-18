// SPDX-License-Identifier: Apache-2.0
// Package sessaocli is the `cialai sessao` command: a local program asks the
// running studio to open or focus a terminal session by a stable key
// (`abrir`), or to type one line into the program of a session that already
// exists (`escrever`).
//
// The request goes over the owner-only host IPC to the sidecar, which hands it
// to the desktop as an event. The path is one way: the command knows that the
// studio received the request, not what the desktop did with it. A program
// that needs to know the line arrived confirms it on its own side, the way the
// task panel does with a marker in the text and a hook of the agent.
package sessaocli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/Cialai/cialai/packages/tunnel-core/internal/brotohostipc"
	"github.com/Cialai/cialai/packages/tunnel-core/internal/studiosession"
)

// Exit codes follow `cialai broto`: 120 when the studio is closed, 125 for
// wrong usage. 121 is a studio that is open but older than the command: the
// package was updated and the app was not reopened yet.
const (
	ExitClosed   = 120
	ExitOutdated = 121
	ExitUsage    = 125
)

// callError tells a closed studio from one that refused the method.
func (c CLI) callError(jsonMode bool, err error) int {
	if err != nil && err.Error() == "method not allowed" {
		return c.fail(jsonMode, ExitOutdated, errors.New("O Cialai aberto é anterior a este comando. Feche e abra o Cialai para usar a versão instalada."))
	}
	return c.fail(jsonMode, ExitClosed, errors.New("O Cialai não está aberto neste computador."))
}

const usage = "uso: cialai sessao abrir --chave <chave> --pasta <pasta> [--nome <nome>] [--subtitulo <texto>] [--icone <ícone>] [--json] [-- <comando> <argumentos>]\n" +
	"     cialai sessao escrever --chave <chave> --texto <linha> [--json]"

type Caller func(context.Context, string, json.RawMessage) (json.RawMessage, error)

type CLI struct {
	Call     Caller
	Out, Err io.Writer
	// Stat checks the folder; tests replace it.
	Stat func(string) (os.FileInfo, error)
}

func Run(ctx context.Context, args []string, out, errout io.Writer) int {
	path, err := brotohostipc.DefaultPath()
	if err != nil {
		fmt.Fprintln(errout, "O Cialai não está aberto neste computador.")
		return ExitClosed
	}
	c := CLI{Out: out, Err: errout, Stat: os.Stat}
	c.Call = func(ctx context.Context, method string, params json.RawMessage) (json.RawMessage, error) {
		return brotohostipc.Call(ctx, path, method, params)
	}
	return c.Run(ctx, args)
}

func (c CLI) Run(ctx context.Context, args []string) int {
	if len(args) > 0 && args[0] == "escrever" {
		return c.write(ctx, args[1:])
	}
	request, jsonMode, err := parse(args)
	if err != nil {
		return c.fail(jsonMode, ExitUsage, err)
	}
	if request.Cwd, err = filepath.Abs(request.Cwd); err != nil {
		return c.fail(jsonMode, ExitUsage, errors.New("a pasta precisa ser um caminho absoluto"))
	}
	request.Cwd = filepath.Clean(request.Cwd)
	if info, statErr := c.Stat(request.Cwd); statErr != nil || !info.IsDir() {
		return c.fail(jsonMode, ExitUsage, fmt.Errorf("pasta não encontrada: %s", request.Cwd))
	}
	if request.Name == "" {
		request.Name = request.Key
	}
	if err = request.Validate(); err != nil {
		return c.fail(jsonMode, ExitUsage, err)
	}
	params, _ := json.Marshal(request)
	callCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if _, err = c.Call(callCtx, studiosession.Method, params); err != nil {
		return c.callError(jsonMode, err)
	}
	if jsonMode {
		raw, _ := json.Marshal(map[string]any{"key": request.Key, "delivered": true})
		fmt.Fprintln(c.Out, string(raw))
	} else {
		fmt.Fprintf(c.Out, "Sessão %s pedida ao Cialai.\n", request.Key)
	}
	return 0
}

// write sends one line to the program of the session. The desktop types it
// only into a session with a program in the foreground, never into the shell.
func (c CLI) write(ctx context.Context, args []string) int {
	var request studiosession.WriteRequest
	jsonMode := false
	seen := map[string]bool{}
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--json" {
			jsonMode = true
			continue
		}
		target := map[string]*string{"--chave": &request.Key, "--texto": &request.Text}[arg]
		if target == nil {
			return c.fail(jsonMode, ExitUsage, fmt.Errorf("opção desconhecida: %s\n%s", arg, usage))
		}
		if seen[arg] {
			return c.fail(jsonMode, ExitUsage, fmt.Errorf("opção repetida: %s", arg))
		}
		seen[arg] = true
		i++
		if i >= len(args) {
			return c.fail(jsonMode, ExitUsage, fmt.Errorf("a opção %s exige valor", arg))
		}
		*target = args[i]
	}
	if request.Key == "" || request.Text == "" {
		return c.fail(jsonMode, ExitUsage, errors.New(usage))
	}
	if err := request.Validate(); err != nil {
		return c.fail(jsonMode, ExitUsage, err)
	}
	params, _ := json.Marshal(request)
	callCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if _, err := c.Call(callCtx, studiosession.WriteMethod, params); err != nil {
		return c.callError(jsonMode, err)
	}
	if jsonMode {
		raw, _ := json.Marshal(map[string]any{"key": request.Key, "delivered": true})
		fmt.Fprintln(c.Out, string(raw))
	} else {
		fmt.Fprintf(c.Out, "Texto entregue ao Cialai para a sessão %s.\n", request.Key)
	}
	return 0
}

func (c CLI) fail(jsonMode bool, code int, err error) int {
	if jsonMode {
		raw, _ := json.Marshal(map[string]any{"failure": err.Error(), "code": code})
		fmt.Fprintln(c.Out, string(raw))
	} else {
		fmt.Fprintln(c.Err, err.Error())
	}
	return code
}

func parse(args []string) (studiosession.Request, bool, error) {
	var request studiosession.Request
	jsonMode := false
	if len(args) == 0 || args[0] != "abrir" {
		for _, arg := range args {
			if arg == "--json" {
				jsonMode = true
			}
		}
		return request, jsonMode, errors.New(usage)
	}
	seen := map[string]bool{}
	for i := 1; i < len(args); i++ {
		arg := args[i]
		if arg == "--" {
			request.Argv = append([]string{}, args[i+1:]...)
			break
		}
		if arg == "--json" {
			jsonMode = true
			continue
		}
		target := map[string]*string{
			"--chave":     &request.Key,
			"--pasta":     &request.Cwd,
			"--nome":      &request.Name,
			"--subtitulo": &request.Subtitle,
			"--icone":     &request.Icon,
		}[arg]
		if target == nil {
			return request, jsonMode, fmt.Errorf("opção desconhecida: %s\n%s", arg, usage)
		}
		if seen[arg] {
			return request, jsonMode, fmt.Errorf("opção repetida: %s", arg)
		}
		seen[arg] = true
		i++
		if i >= len(args) {
			return request, jsonMode, fmt.Errorf("a opção %s exige valor", arg)
		}
		*target = args[i]
	}
	if request.Key == "" || request.Cwd == "" {
		return request, jsonMode, errors.New(usage)
	}
	return request, jsonMode, nil
}
