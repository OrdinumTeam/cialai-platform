// SPDX-License-Identifier: Apache-2.0
package sidecar

import (
	"context"
	"encoding/json"

	"github.com/Cialai/cialai/packages/tunnel-core/internal/studiosession"
)

// hostCommand serves the owner-only host IPC: the studio session request goes
// to the desktop as an event, every other method stays with the Broto calls.
func (r *runtimeState) hostCommand(ctx context.Context, method string, raw json.RawMessage) (any, error) {
	if method == studiosession.Method {
		return r.studioSessionOpen(raw)
	}
	if method == studiosession.WriteMethod {
		return r.studioSessionWrite(raw)
	}
	return r.brotoCommand(ctx, method, raw)
}

// studioSessionOpen checks the request again and hands it to the desktop. The
// sidecar cannot see the studio, so the reply only says it was delivered.
func (r *runtimeState) studioSessionOpen(raw json.RawMessage) (any, error) {
	request, err := studiosession.Decode(raw)
	if err != nil {
		return nil, err
	}
	r.emit(studiosession.Event, request)
	return map[string]any{"delivered": true, "key": request.Key}, nil
}

// studioSessionWrite checks the line again and hands it to the desktop, which
// types it only into a session with a program in the foreground.
func (r *runtimeState) studioSessionWrite(raw json.RawMessage) (any, error) {
	request, err := studiosession.DecodeWrite(raw)
	if err != nil {
		return nil, err
	}
	r.emit(studiosession.WriteEvent, request)
	return map[string]any{"delivered": true, "key": request.Key}, nil
}
