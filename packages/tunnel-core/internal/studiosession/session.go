// SPDX-License-Identifier: Apache-2.0
// Package studiosession describes a request, made by a local program, to open
// or focus a terminal session in the running desktop studio.
//
// The same validation runs in the `cialai sessao` command, in the owner-only
// host IPC and in the sidecar, so a malformed request never reaches the
// desktop. The desktop checks the folder and the look again before acting.
package studiosession

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Method is the host IPC method, and Event the sidecar event the desktop
// receives. The event stays out of `session.*`, which already names the phone
// bridge sessions on `tunnel://devices`.
const (
	Method = "studio.session.open"
	Event  = "studio.session.open"
)

// Limits follow the desktop: the journal tag rule, the presentation name and
// subtitle limits and a typed line that fits comfortably in a shell.
const (
	MaxName     = 120
	MaxSubtitle = 120
	MaxArgs     = 256
	MaxArg      = 8 << 10
	MaxLine     = 32 << 10
	MaxPath     = 4096
)

var (
	keyPattern  = regexp.MustCompile(`^[A-Za-z0-9_-]{1,80}$`)
	iconPattern = regexp.MustCompile(`^[a-z0-9-]{1,32}$`)
)

// Request asks the studio to focus the session whose key is Key, or to open it
// in Cwd and type Argv once its shell is ready. The key becomes the terminal
// tag, so the journal keeps the history under the same name across restarts.
type Request struct {
	Key      string   `json:"key"`
	Name     string   `json:"name,omitempty"`
	Subtitle string   `json:"subtitle,omitempty"`
	Icon     string   `json:"icon,omitempty"`
	Cwd      string   `json:"cwd"`
	Argv     []string `json:"argv,omitempty"`
}

// Decode reads exactly one request object with no unknown field.
func Decode(raw json.RawMessage) (Request, error) {
	var request Request
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&request); err != nil {
		return Request{}, errors.New("pedido de sessão inválido")
	}
	if decoder.More() {
		return Request{}, errors.New("pedido de sessão inválido")
	}
	return request, request.Validate()
}

// Validate checks the request without touching the disk.
func (r Request) Validate() error {
	if !keyPattern.MatchString(r.Key) {
		return errors.New("a chave aceita só letras, números, hífen e sublinhado, até 80 caracteres")
	}
	if err := text("nome", r.Name, MaxName); err != nil {
		return err
	}
	if err := text("subtítulo", r.Subtitle, MaxSubtitle); err != nil {
		return err
	}
	if r.Icon != "" && !iconPattern.MatchString(r.Icon) {
		return errors.New("ícone inválido")
	}
	if r.Cwd == "" || len(r.Cwd) > MaxPath || !filepath.IsAbs(r.Cwd) || strings.ContainsRune(r.Cwd, 0) {
		return errors.New("a pasta precisa ser um caminho absoluto")
	}
	if len(r.Argv) > MaxArgs {
		return fmt.Errorf("o comando aceita até %d argumentos", MaxArgs)
	}
	total := 0
	for index, arg := range r.Argv {
		if len(arg) > MaxArg || !utf8.ValidString(arg) || strings.ContainsAny(arg, "\x00\r\n") {
			return fmt.Errorf("o argumento %d do comando é inválido", index+1)
		}
		if index == 0 && strings.TrimSpace(arg) == "" {
			return errors.New("o programa do comando está vazio")
		}
		total += len(arg) + 1
	}
	if total > MaxLine {
		return errors.New("o comando passa do tamanho de uma linha")
	}
	return nil
}

func text(label, value string, max int) error {
	if utf8.RuneCountInString(value) > max || !utf8.ValidString(value) {
		return fmt.Errorf("o %s passa de %d caracteres", label, max)
	}
	for _, r := range value {
		if unicode.IsControl(r) {
			return fmt.Errorf("o %s tem caractere de controle", label)
		}
	}
	return nil
}
