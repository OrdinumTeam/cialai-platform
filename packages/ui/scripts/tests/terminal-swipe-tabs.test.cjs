// SPDX-License-Identifier: Apache-2.0
// Deslizar para os lados troca de aba no celular, pelo mesmo tratador de toque
// da rolagem: eixo decidido nos primeiros 10 px, lateral só com 64 px ou mais
// e fora de 24 px das bordas. A rolagem vertical não muda em nada. E segurar a
// pílula por 480 ms abre as ações da aba.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const loadScroll = () => import('../../src/terminals/touch-scroll.js');
const loadHold = () => import('../../src/terminals/phone-tabs.js');
const loadTabs = () => import('../../src/terminals/terminal-tabs.js');

async function harness({ swipe = true, width = 400, rowHeight = 16 } = {}) {
  const { createTouchScroll, ...constants } = await loadScroll();
  const calls = { scrolled: [], wheel: [], swipes: [], frames: [] };
  let nextFrame = 1;
  const scroll = createTouchScroll({
    rowHeight: () => rowHeight,
    scrollLines: (rows) => calls.scrolled.push(rows),
    sendWheel: (direction, count) => calls.wheel.push([direction, count]),
    hasScrollback: () => true,
    mouseTracking: () => false,
    requestFrame: (callback) => { const id = nextFrame++; calls.frames.push({ id, callback }); return id; },
    cancelFrame: (id) => { calls.frames = calls.frames.filter((frame) => frame.id !== id); },
    ...(swipe ? { onSwipe: (direction) => calls.swipes.push(direction), viewportWidth: () => width } : {}),
  });
  return { scroll, calls, ...constants };
}

// Arrasto em passos de 16 ms de (x0, y0) até (x1, y1).
function drag(scroll, [x0, y0], [x1, y1], steps = 8) {
  scroll.start(y0, 0, x0);
  for (let index = 1; index <= steps; index += 1) {
    scroll.move(y0 + ((y1 - y0) * index) / steps, index * 16, x0 + ((x1 - x0) * index) / steps);
  }
  return scroll.end(steps * 16 + 4);
}

test('os limiares do documento 18 ficam nas constantes', async () => {
  const { SWIPE_AXIS_SLOP, SWIPE_MIN_DISTANCE, SWIPE_EDGE, TERMINAL_SWIPE_EVENT } = await loadScroll();
  assert.deepEqual([SWIPE_AXIS_SLOP, SWIPE_MIN_DISTANCE, SWIPE_EDGE], [10, 64, 24]);
  assert.equal(TERMINAL_SWIPE_EVENT, 'cialai-terminal-swipe');
});

test('dedo para a esquerda vai para a aba seguinte, para a direita volta', async () => {
  const { scroll, calls } = await harness();
  assert.equal(drag(scroll, [300, 200], [220, 204]), false, 'troca de aba não vira inércia');
  drag(scroll, [100, 200], [180, 196]);
  assert.deepEqual(calls.swipes, [1, -1]);
  assert.deepEqual(calls.scrolled, [], 'o eixo lateral não rola o terminal');
  assert.equal(calls.frames.length, 0);
});

test('lateral com menos de 64 px não troca de aba', async () => {
  const { scroll, calls } = await harness();
  drag(scroll, [300, 200], [237, 200]);
  assert.deepEqual(calls.swipes, []);
  drag(scroll, [300, 200], [236, 200]);
  assert.deepEqual(calls.swipes, [1]);
});

test('o gesto que começa a menos de 24 px da borda é do voltar do sistema', async () => {
  const { scroll, calls } = await harness({ width: 400 });
  drag(scroll, [23, 200], [200, 200]);
  drag(scroll, [377, 200], [200, 200]);
  assert.deepEqual(calls.swipes, []);
  drag(scroll, [24, 200], [200, 200]);
  drag(scroll, [376, 200], [200, 200]);
  assert.deepEqual(calls.swipes, [-1, 1]);
});

test('o eixo é decidido nos primeiros 10 px: diagonal mais vertical rola e não troca', async () => {
  const { scroll, calls } = await harness();
  drag(scroll, [200, 400], [260, 300]);
  assert.deepEqual(calls.swipes, []);
  assert.ok(calls.scrolled.reduce((sum, rows) => sum + rows, 0) > 0, 'rolou');
});

test('depois de decidido o eixo, o gesto não muda de ideia', async () => {
  const { scroll, calls } = await harness();
  // Começa vertical e depois corre 120 px para o lado: segue rolagem.
  scroll.start(300, 0, 200);
  scroll.move(285, 16, 200);
  scroll.move(280, 32, 80);
  scroll.end(48);
  assert.deepEqual(calls.swipes, []);
  // Começa lateral e depois desce 200 px: segue troca de aba, sem rolar.
  calls.scrolled.length = 0;
  scroll.start(300, 0, 300);
  scroll.move(301, 16, 285);
  scroll.move(500, 32, 220);
  scroll.end(48);
  assert.deepEqual(calls.swipes, [1]);
  assert.deepEqual(calls.scrolled, []);
});

test('a rolagem vertical é a mesma, com e sem o gesto lateral ligado', async () => {
  const script = (scroll) => {
    scroll.start(500, 0, 200);
    for (let index = 1; index <= 6; index += 1) scroll.move(500 - index * 37, index * 16, 200 + (index % 2 ? 3 : -3));
    return scroll.end(100);
  };
  const withSwipe = await harness({ swipe: true });
  const without = await harness({ swipe: false });
  assert.equal(script(withSwipe.scroll), script(without.scroll));
  assert.deepEqual(withSwipe.calls.scrolled, without.calls.scrolled);
  assert.equal(withSwipe.calls.frames.length, without.calls.frames.length, 'a inércia sai igual');
  // E pequenos arrastos, antes de decidir o eixo, rolam como antes.
  const a = await harness({ swipe: true });
  const b = await harness({ swipe: false });
  for (const { scroll } of [a, b]) { scroll.start(300, 0, 200); scroll.move(291, 16, 200); scroll.move(282, 32, 200); scroll.end(200); }
  assert.deepEqual(a.calls.scrolled, b.calls.scrolled);
});

test('sem posição horizontal o gesto é só vertical, como no computador', async () => {
  const { scroll, calls } = await harness();
  scroll.start(300, 0);
  scroll.move(268, 16);
  scroll.end(400);
  assert.deepEqual(calls.scrolled, [2]);
  assert.deepEqual(calls.swipes, []);
});

test('cancelar no meio esquece o gesto lateral', async () => {
  const { scroll, calls } = await harness();
  scroll.start(200, 0, 300);
  scroll.move(200, 16, 200);
  scroll.cancel();
  scroll.end(40);
  assert.deepEqual(calls.swipes, []);
});

test('a aba vizinha dá a volta nas pontas', async () => {
  const { stepTab } = await loadTabs();
  const tabs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(stepTab(tabs, 'a', 1), 'b');
  assert.equal(stepTab(tabs, 'c', 1), 'a');
  assert.equal(stepTab(tabs, 'a', -1), 'c');
  assert.equal(stepTab([{ id: 'a' }], 'a', 1), null, 'uma aba só não troca');
});

function clock() {
  const timers = new Map();
  let next = 1;
  return {
    schedule: (fn, ms) => { const id = next++; timers.set(id, { fn, ms }); return id; },
    cancel: (id) => timers.delete(id),
    fire: () => { for (const [id, timer] of [...timers]) { timers.delete(id); timer.fn(); } },
    pending: () => [...timers.values()].map((timer) => timer.ms),
  };
}

test('segurar a pílula 480 ms abre as ações e engole o clique de soltar', async () => {
  const { createTabHold, TAB_HOLD_MS } = await loadHold();
  assert.equal(TAB_HOLD_MS, 480);
  const time = clock();
  const held = [];
  const gesture = createTabHold({ hold: (id) => held.push(id), schedule: time.schedule, cancel: time.cancel });
  gesture.pointerDown('t1', 100, 20);
  assert.deepEqual(time.pending(), [480]);
  time.fire();
  assert.deepEqual(held, ['t1']);
  gesture.pointerUp();
  assert.equal(gesture.click('t1'), false, 'soltar depois de segurar não ativa a aba');
  assert.equal(gesture.click('t1'), true, 'o toque seguinte volta a ativar');
});

test('toque curto ativa; arrastar mais de 10 px cancela o segurar', async () => {
  const { createTabHold } = await loadHold();
  const time = clock();
  const held = [];
  const gesture = createTabHold({ hold: (id) => held.push(id), schedule: time.schedule, cancel: time.cancel });
  gesture.pointerDown('t1', 100, 20);
  gesture.pointerUp();
  assert.deepEqual(time.pending(), []);
  assert.equal(gesture.click('t1'), true);
  gesture.pointerDown('t2', 100, 20);
  gesture.pointerMove(106, 26);
  assert.deepEqual(time.pending(), [480], '8,5 px ainda é toque');
  gesture.pointerMove(111, 20);
  assert.deepEqual(time.pending(), [], 'a fileira rolou');
  time.fire();
  assert.deepEqual(held, []);
  // Teclado: o clique sem ponteiro ativa direto.
  assert.equal(gesture.click('t3'), true);
});

test('o click de soltar depois de segurar não chega à folha que abriu', async () => {
  const { swallowReleaseClick } = await loadHold();
  const listeners = new Map();
  const target = {
    addEventListener: (type, fn, capture) => { assert.equal(capture, true); listeners.set(type, fn); },
    removeEventListener: (type) => listeners.delete(type),
  };
  const time = clock();
  const event = (type) => { let stopped = false; let prevented = false; listeners.get(type)?.({ type, stopPropagation: () => { stopped = true; }, preventDefault: () => { prevented = true; } }); return stopped && prevented; };
  swallowReleaseClick(target, { schedule: time.schedule, cancel: time.cancel });
  assert.deepEqual(time.pending(), [10_000], 'com o dedo ainda na tela, o guarda espera');
  listeners.get('pointerup')();
  assert.deepEqual(time.pending(), [600]);
  assert.equal(event('mousedown'), true);
  assert.equal(event('mouseup'), true);
  assert.equal(event('click'), true);
  assert.equal(listeners.size, 0, 'sai no primeiro click');
  // Sem click, sai sozinho pouco depois de soltar.
  swallowReleaseClick(target, { schedule: time.schedule, cancel: time.cancel });
  listeners.get('pointercancel')();
  time.fire();
  assert.equal(listeners.size, 0);
  assert.doesNotThrow(() => swallowReleaseClick(null)());
});
