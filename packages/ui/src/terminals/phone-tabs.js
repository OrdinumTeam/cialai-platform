// SPDX-License-Identifier: Apache-2.0
// Gesto das pílulas de aba do celular. O toque curto ativa a aba. Segurar
// 480 ms abre as ações dela, renomear e fechar, e o click que o sistema ainda
// mandar ao soltar é engolido, no mesmo padrão dos 450 ms da barra de teclas.
// Arrastar mais de 10 px cancela: a fileira rola para os lados e a rolagem
// não pode virar menu.
//
// Sem DOM nem React: quem usa entrega `hold(id)`, e os relógios podem ser
// trocados no teste.

export const TAB_HOLD_MS = 480;
export const TAB_HOLD_SLOP = 10;

const defaultSchedule = (fn, ms) => globalThis.setTimeout(fn, ms);
const defaultCancel = (id) => globalThis.clearTimeout(id);

export function createTabHold({ hold, schedule = defaultSchedule, cancel = defaultCancel }) {
  let timer = null;
  let origin = null;
  // Pílula cujo toque longo abriu as ações; o click dela não ativa a aba.
  let held = null;
  const clearTimer = () => {
    if (timer !== null) cancel(timer);
    timer = null;
    origin = null;
  };
  return {
    pointerDown(id, x, y) {
      clearTimer();
      held = null;
      origin = { x, y };
      timer = schedule(() => {
        timer = null;
        origin = null;
        held = id;
        hold(id);
      }, TAB_HOLD_MS);
    },
    pointerMove(x, y) {
      if (!origin) return;
      if (Math.hypot(x - origin.x, y - origin.y) > TAB_HOLD_SLOP) clearTimer();
    },
    pointerUp: clearTimer,
    pointerCancel: clearTimer,
    // Verdadeiro quando o click deve ativar a aba.
    click(id) {
      const swallowed = held === id;
      held = null;
      clearTimer();
      return !swallowed;
    },
    dispose: clearTimer,
  };
}

// Depois do toque longo, o sistema ainda manda o click de soltar, e com o
// menu do sistema desligado o Chrome do Android o manda como toque comum. Ele
// cairia no fundo da folha que acabou de abrir e a fecharia. Este guarda
// engole os eventos de mouse e o click desse soltar, e sai no primeiro click,
// pouco depois do dedo sair ou, sem notícia do dedo, depois de `fallback` ms.
const RELEASE_EVENTS = Object.freeze(['mousedown', 'mouseup', 'click']);
export function swallowReleaseClick(target = globalThis.document, { wait = 600, fallback = 10_000, schedule = defaultSchedule, cancel = defaultCancel } = {}) {
  if (!target?.addEventListener) return () => {};
  let timer = null;
  const stop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'click') done();
  };
  const arm = () => {
    if (timer !== null) cancel(timer);
    timer = schedule(done, wait);
  };
  function done() {
    if (timer !== null) cancel(timer);
    timer = null;
    for (const type of RELEASE_EVENTS) target.removeEventListener(type, stop, true);
    target.removeEventListener('pointerup', arm, true);
    target.removeEventListener('pointercancel', arm, true);
  }
  for (const type of RELEASE_EVENTS) target.addEventListener(type, stop, true);
  target.addEventListener('pointerup', arm, true);
  target.addEventListener('pointercancel', arm, true);
  timer = schedule(done, fallback);
  return done;
}
