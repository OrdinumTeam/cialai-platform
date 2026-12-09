// SPDX-License-Identifier: Apache-2.0
// Substitui @tauri-apps/api/core na janela do Broto para Android. A Activity
// expõe CialaiBrotoAndroid.invoke e responde em __cialaiBrotoReply: sucesso
// traz o resultado em JSON e falha traz o código de erro, como o Tauri faz.
const pending = new Map();
let next = 1;

window.__cialaiBrotoReply = (id, ok, payload) => {
  const call = pending.get(id);
  if (!call) return;
  pending.delete(id);
  if (!ok) { call.reject(payload); return; }
  try { call.resolve(JSON.parse(payload)); }
  catch { call.reject('invalid_bridge_response'); }
};

export function invoke(command, args = {}) {
  const native = window.CialaiBrotoAndroid;
  if (!native) return Promise.reject('bridge_unavailable');
  return new Promise((resolve, reject) => {
    const id = next++;
    pending.set(id, { resolve, reject });
    native.invoke(id, command, JSON.stringify(args));
  });
}
