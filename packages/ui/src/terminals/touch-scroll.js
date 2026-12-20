// SPDX-License-Identifier: Apache-2.0
// Rolagem por toque do terminal. O xterm 6 trocou o viewport pelo scrollable
// do VS Code e deixou de tratar touchstart e touchmove: no celular a tela nao
// sobe para ler o que passou. Este controlador converte o arrasto vertical em
// linhas do proprio xterm. No buffer alternativo, sem historico, o arrasto
// vira roda do mouse para o programa que acompanha o mouse e nada para os
// outros: setas, que a roda do desktop manda, num agente recuperam o
// historico de comandos em vez de rolar. Uma inercia curta percorre o
// historico longo sem varias passadas de dedo.
//
// Sem DOM aqui: quem liga aos eventos injeta medida de linha, rolagem, relato
// de roda e o agendador de quadros, o que deixa a conta testavel em Node.

// Velocidade em px/ms a partir da qual soltar o dedo continua rolando.
export const FLING_MIN_SPEED = 0.25;
// Velocidade em px/ms em que a inercia para.
export const FLING_STOP_SPEED = 0.02;
// Teto de velocidade: evita saltos de centenas de linhas num arrasto brusco.
export const FLING_MAX_SPEED = 6;
// Fator de atrito por quadro de 16 ms, proximo ao do UIScrollView.
export const FLING_FRICTION = 0.97;
// Pausa entre o ultimo movimento e o soltar que cancela a inercia.
export const FLING_HOLD_MS = 100;
// Teto de entalhes de roda por movimento no buffer alternativo.
export const MAX_WHEEL_PER_MOVE = 3;

// Deslizar para os lados troca de aba no celular. O eixo do gesto e decidido
// nos primeiros 10 px; o lateral so vale com 64 px ou mais e fora de 24 px das
// bordas da tela, que sao do gesto de voltar do Android. Ate o eixo sair, o
// arrasto rola como sempre: a rolagem vertical nao espera nada.
export const SWIPE_AXIS_SLOP = 10;
export const SWIPE_MIN_DISTANCE = 64;
export const SWIPE_EDGE = 24;
// Evento de DOM que o elemento do terminal solta quando o gesto lateral vale.
// `detail.direction` e 1 para a aba seguinte, dedo para a esquerda, e -1 para
// a anterior. Quem hospeda o terminal escuta; o runtime nao sabe de abas aqui.
export const TERMINAL_SWIPE_EVENT = 'cialai-terminal-swipe';

// `onSwipe` e `viewportWidth` sao opcionais. Sem `onSwipe`, ou sem a posicao
// horizontal do toque, o gesto e so vertical, exatamente como antes.
export function createTouchScroll({ rowHeight, scrollLines, sendWheel, hasScrollback, mouseTracking = () => true, requestFrame, cancelFrame, onSwipe = null, viewportWidth = () => Infinity }) {
  let lastY = 0;
  let lastTime = 0;
  let velocity = 0;
  let carry = 0;
  let frame = null;
  let frameTime = 0;
  // Gesto lateral: onde o dedo desceu, se desceu na borda, o eixo decidido e
  // a ultima posicao horizontal.
  let originX = null;
  let originY = 0;
  let lastX = null;
  let fromEdge = false;
  let axis = null;

  function stopFling() {
    if (frame != null) cancelFrame(frame);
    frame = null;
  }

  // Pixels acumulados viram linhas inteiras; a fracao fica para o proximo
  // movimento, entao um arrasto lento tambem anda.
  function apply(pixels, wheel) {
    const height = Math.max(1, rowHeight() || 1);
    carry += pixels / height;
    const rows = carry > 0 ? Math.floor(carry) : Math.ceil(carry);
    if (!rows) return 0;
    carry -= rows;
    if (hasScrollback()) scrollLines(rows);
    // Roda do mouse só quando um programa vivo acompanha o mouse de verdade. A
    // marca vem revalidada depois do replay: um programa já encerrado pode ter
    // deixado o modo ligado no histórico, e sem esta guarda o dedo injetaria o
    // relato de roda como texto.
    else if (wheel && sendWheel && mouseTracking()) sendWheel(rows > 0 ? 1 : -1, Math.min(Math.abs(rows), MAX_WHEEL_PER_MOVE));
    return rows;
  }

  function step(time) {
    frame = null;
    const elapsed = Math.min(64, Math.max(1, time - frameTime));
    frameTime = time;
    apply(velocity * elapsed, false);
    velocity *= FLING_FRICTION ** (elapsed / 16);
    if (Math.abs(velocity) >= FLING_STOP_SPEED) frame = requestFrame(step);
  }

  const tracksSwipe = (x) => typeof onSwipe === 'function' && Number.isFinite(x);

  return {
    start(y, time, x) {
      stopFling();
      lastY = y;
      lastTime = time;
      velocity = 0;
      carry = 0;
      axis = null;
      originX = tracksSwipe(x) ? x : null;
      lastX = originX;
      originY = y;
      if (originX !== null) {
        const width = Number(viewportWidth()) || Infinity;
        fromEdge = x < SWIPE_EDGE || x > width - SWIPE_EDGE;
      }
    },
    // Dedo para cima (y menor) mostra o que vem depois, como a roda para baixo.
    move(y, time, x) {
      if (originX !== null && Number.isFinite(x)) {
        lastX = x;
        if (axis === null) {
          const dx = Math.abs(x - originX);
          const dy = Math.abs(y - originY);
          if (Math.max(dx, dy) >= SWIPE_AXIS_SLOP) axis = dx > dy ? 'x' : 'y';
          // O eixo lateral para a rolagem ali mesmo: o resto do arrasto e da
          // troca de aba, e soltar nao vira inercia.
          if (axis === 'x') { velocity = 0; carry = 0; }
        }
        if (axis === 'x') {
          lastY = y;
          lastTime = time;
          return 0;
        }
      }
      const dy = lastY - y;
      const elapsed = Math.max(1, time - lastTime);
      const sample = Math.max(-FLING_MAX_SPEED, Math.min(FLING_MAX_SPEED, dy / elapsed));
      velocity = velocity * 0.4 + sample * 0.6;
      lastY = y;
      lastTime = time;
      return apply(dy, true);
    },
    end(time) {
      if (axis === 'x') {
        const dx = lastX - originX;
        axis = null;
        originX = null;
        if (!fromEdge && Math.abs(dx) >= SWIPE_MIN_DISTANCE) onSwipe(dx < 0 ? 1 : -1);
        return false;
      }
      axis = null;
      originX = null;
      const held = time - lastTime > FLING_HOLD_MS;
      if (held || !hasScrollback() || Math.abs(velocity) < FLING_MIN_SPEED) { velocity = 0; return false; }
      frameTime = time;
      frame = requestFrame(step);
      return true;
    },
    cancel() {
      stopFling();
      velocity = 0;
      carry = 0;
      axis = null;
      originX = null;
    },
    get flinging() { return frame != null; },
  };
}
