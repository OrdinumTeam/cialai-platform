// SPDX-License-Identifier: Apache-2.0
// Importado pela página aberta com a ponte de restore-tail-bridge.js. O título
// é o resultado lido pela máquina.
//
// Ao reabrir o app, toda aba volta com o fim do histórico à vista: a ativa da
// sessão aberta, as outras abas da mesma sessão quando a pessoa as escolhe,
// mesmo depois de a janela maximizar e voltar antes do primeiro clique, e a
// sessão de um terminal que não estava aberta. A medida é a do buffer do
// xterm real, que decide as linhas desenhadas: a vista no fim, a última saída
// gravada visível e o aviso de histórico restaurado na penúltima linha, com
// o cursor embaixo.
//
// Ir de uma aba com shell vivo a uma aba com a faixa de Abrir shell e voltar
// não manda redimensionamento nenhum ao PTY vivo: a faixa reserva espaço só
// no terminal da própria aba.
import * as runtime from '../src/terminals/runtime.js';

const TABS = 'restore-tabs';
const ACTIVE = 't_restore_server';
const THIRD = 't_restore_third';
const SINGLE = 'restore-single';

const pause = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));
const frames = (count = 2) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(count);
});
const assert = (value, message) => { if (!value) throw new Error(message); };
async function until(test, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (!test()) {
    if (Date.now() > deadline) throw new Error(`Timeout: ${label}`);
    await pause();
  }
  return test();
}

function view(tag) {
  const terminal = runtime.getTerminal(tag);
  const { term } = terminal;
  const buffer = term.buffer.active;
  const lines = [];
  for (let row = 0; row < term.rows; row += 1) lines.push(buffer.getLine(buffer.viewportY + row)?.translateToString(true) ?? '');
  const last = lines.findIndex((line) => line === `FIM-${tag}`);
  const filled = lines.map((line, row) => (line.trim() ? row : -1)).filter((row) => row >= 0);
  return { terminal, buffer, rows: term.rows, lines, last, lastFilled: filled.at(-1) ?? -1 };
}

// A última saída gravada visível, com o aviso logo abaixo dela na penúltima
// linha e o cursor na última. Vista presa no alto do buffer ou linhas vazias
// no lugar do histórico reprovam.
function assertTail(tag, label) {
  const { terminal, buffer, rows, lines, last, lastFilled } = view(tag);
  const shown = `${label}: viewportY ${buffer.viewportY} baseY ${buffer.baseY}, ${rows} linhas, topo "${lines[0]}", fim "${lines[lastFilled] ?? ''}"`;
  assert(terminal.host, `${label}: o terminal não está na tela`);
  assert(buffer.viewportY === buffer.baseY, `${shown}: a vista não está no fim do histórico`);
  assert(last >= 0, `${shown}: a última saída gravada não aparece`);
  assert(lastFilled === last + 1 && lastFilled === rows - 2, `${shown}: o aviso não está logo abaixo da última saída, na penúltima linha`);
  // A faixa de Abrir shell fica por cima do terminal: a linha do cursor, a
  // última do xterm, termina acima dela.
  const screen = terminal.term.element.querySelector('.xterm-screen').getBoundingClientRect();
  const bar = terminal.host.parentElement.querySelector(':scope > .terminais-terminal__end');
  assert(bar, `${label}: sem a faixa de histórico restaurado`);
  const covered = Math.round(screen.bottom - bar.getBoundingClientRect().top);
  assert(covered <= 0, `${label}: a faixa cobre ${covered}px das últimas linhas do terminal`);
}

async function shown(tag) {
  await until(() => runtime.getTerminal(tag)?.host, `${tag} na tela`);
  // O xterm volta a desenhar um quadro depois de entrar na tela; dois quadros
  // e uma pausa cobrem o encaixe com espera de 50 ms.
  await frames(2);
  await pause(150);
  await frames(2);
}

// O painel encolhe a duas linhas e volta. O terminal sem PTY não tem ConPTY
// para redesenhar: ao crescer, o histórico desce de volta para a tela.
async function shrinkAndGrow(tag) {
  const terminal = runtime.getTerminal(tag);
  const host = terminal.host;
  const rows = terminal.term.rows;
  host.style.flex = '0 0 44px';
  await until(() => terminal.term.rows <= 2, `${tag} encolhido`);
  host.style.flex = '';
  await until(() => terminal.term.rows === rows, `${tag} de volta ao tamanho`);
  await frames(2);
  await pause(100);
}

// A janela maximiza e volta: o runner muda o tamanho da página.
async function maximizeAndRestore() {
  assert(typeof window.__cialaiResize === 'function', 'o runner não expôs a troca de tamanho da janela');
  const { innerWidth: width, innerHeight: height } = window;
  await window.__cialaiResize(width + 400, height + 250);
  await until(() => window.innerHeight === height + 250, 'janela maximizada');
  await frames(2);
  await pause(150);
  await window.__cialaiResize(width, height);
  await until(() => window.innerHeight === height, 'janela de volta');
  await frames(2);
  await pause(150);
}

const tabOf = (tag) => document.getElementById(`terminais-termtab-${tag}`);
const resizesOf = (id) => window.__restoreTail.calls.filter(({ cmd, args }) => cmd === 'pty_resize' && args.id === id).length;

try {
  await until(() => [ACTIVE, TABS, THIRD, SINGLE].every((tag) => {
    const terminal = runtime.getTerminal(tag);
    return terminal?.saved && !terminal.replaying && terminal.term.buffer.active.length > 160;
  }), 'histórico restaurado nas quatro abas');
  await shown(ACTIVE);
  await maximizeAndRestore();
  assertTail(ACTIVE, 'aba ativa ao reabrir, depois de maximizar e voltar');

  const tab = tabOf(TABS);
  assert(tab, 'faixa de abas sem a primeira aba');
  tab.click();
  await shown(TABS);
  assertTail(TABS, 'aba inativa ao ser escolhida pela primeira vez');
  tabOf(THIRD).click();
  await shown(THIRD);
  assertTail(THIRD, 'terceira aba ao ser escolhida pela primeira vez');

  tab.click();
  await shown(TABS);
  await shrinkAndGrow(TABS);
  assertTail(TABS, 'aba depois de o painel encolher e crescer');

  document.getElementById(`terminais-termtab-${ACTIVE}`).click();
  await shown(ACTIVE);
  assertTail(ACTIVE, 'aba ativa de novo');

  // A vista que a pessoa subiu fica onde está ao trocar de aba e voltar.
  const { term } = runtime.getTerminal(ACTIVE);
  term.scrollLines(-20);
  await frames(2);
  const kept = term.buffer.active.viewportY;
  assert(kept < term.buffer.active.baseY, 'a rolagem para cima não andou');
  tab.click();
  await shown(TABS);
  document.getElementById(`terminais-termtab-${ACTIVE}`).click();
  await shown(ACTIVE);
  assert(term.buffer.active.viewportY === kept, `a vista subida voltou em ${term.buffer.active.viewportY}, e não em ${kept}`);
  term.scrollToBottom();

  // Aba nova com shell vivo na mesma sessão. Ir à aba com a faixa e voltar,
  // pelo atalho e pelo clique, não muda linhas nem colunas do shell vivo e
  // não manda redimensionamento ao PTY dele.
  const live = runtime.openTerminal(TABS);
  assert(live, 'a aba nova não abriu');
  await until(() => runtime.getTerminal(live)?.status === 'running' && runtime.getTerminal(live).host, 'shell vivo na aba nova');
  await shown(live);
  await pause(200);
  const shell = runtime.getTerminal(live);
  const size = [shell.term.cols, shell.term.rows];
  const before = resizesOf(shell.ptyId);
  for (const go of [(tag) => runtime.activateTerminal(tag), (tag) => tabOf(tag).click()]) {
    go(ACTIVE);
    await shown(ACTIVE);
    assertTail(ACTIVE, 'aba com a faixa ao lado do shell vivo');
    go(live);
    await shown(live);
    await pause(200);
  }
  const sent = resizesOf(shell.ptyId) - before;
  assert(sent === 0, `ir à aba com a faixa e voltar mandou ${sent} redimensionamentos ao PTY vivo`);
  assert(shell.term.cols === size[0] && shell.term.rows === size[1], `o shell vivo mudou de ${size.join('x')} para ${shell.term.cols}x${shell.term.rows}`);

  runtime.selectSession(SINGLE);
  await shown(SINGLE);
  assertTail(SINGLE, 'sessão de um terminal fora da vista ao reabrir');

  document.title = `PASS: fim do histórico à vista ao reabrir, ${window.__restoreTail.os}`;
} catch (error) {
  document.title = `FAIL: ${error.message}`;
  console.error(error);
}
