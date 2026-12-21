// SPDX-License-Identifier: Apache-2.0
import { getLocale, translate } from '../shared/i18n.js';
// Restauracao de uma sessao que o app perdeu ao fechar. O Rust devolve o
// historico gravado ja com a volta ao estado padrao do terminal no fim; aqui
// ficam o aviso que separa o historico do shell novo, o tamanho em que o
// historico foi escrito e a espera pelo prompt do shell novo antes de digitar
// o comando que retoma o agente.

export const PROMPT_POLL_MS = 100;
// Leituras seguidas sem saida nova que contam como prompt desenhado.
export const PROMPT_QUIET_POLLS = 4;
// Teto da espera, em leituras: oito segundos.
export const PROMPT_MAX_POLLS = 80;

// Linha esmaecida escrita no fim do historico restaurado.
export function restoredNotice(updatedAtMs, now = Date.now()) {
  let text = translate('terminal.restore.restored');
  const at = Number(updatedAtMs);
  if (Number.isFinite(at) && at > 0) {
    const date = new Date(at);
    const locale = getLocale();
    const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
    const savedDate = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }).format(date);
    text += date.toDateString() === new Date(now).toDateString()
      ? ` ${translate('terminal.restore.savedToday', { time })}`
      : ` ${translate('terminal.restore.savedDate', { date: savedDate, time })}`;
  }
  return `\x1b[2m${text}\x1b[0m\r\n`;
}

// A volta ao estado padrao que o Rust grava termina descendo ao pe da tela e
// quebrando a linha, para a linha seguinte nao cobrir nada. Ela aparece no fim
// do historico e tambem no meio, antes da marca de Shell reaberto, cada vez
// que o shell daquela aba volta. Num historico curto cada descida abre um vao,
// e a quebra no pe empurra linhas para fora da vista: na segunda restauracao a
// tela abria quase vazia, pela COR-2 da 0.8.1. O replay corta o historico em
// cada descida e, no lugar dela, poe o cursor logo abaixo da ultima linha com
// algo desenhado, que tambem nao cobre nada.
//
// So conta a descida precedida do fim comum as duas variantes da volta, com
// e sem o Windows: ligar a quebra automatica e limpar o estilo. Uma descida
// solta na saida de um programa fica intacta.
const RESET_END = [0x1b, 0x5b, 0x3f, 0x37, 0x68, 0x1b, 0x5b, 0x30, 0x6d];
const TAIL_JUMP = [0x1b, 0x5b, 0x39, 0x39, 0x39, 0x42, 0x0d, 0x0a];
const RESET_JUMP = [...RESET_END, ...TAIL_JUMP];

function matchesAt(bytes, start, pattern) {
  if (start < 0 || start + pattern.length > bytes.length) return false;
  for (let index = 0; index < pattern.length; index += 1) {
    if (bytes[start + index] !== pattern[index]) return false;
  }
  return true;
}

// Os pedacos do historico entre as descidas da volta ao estado padrao, sem
// elas. Sem descida nenhuma, o historico inteiro num pedaco so. Um historico
// que termina na volta deixa um ultimo pedaco vazio.
export function historyPieces(bytes) {
  const pieces = [];
  let from = 0;
  for (let index = 0; index + RESET_JUMP.length <= bytes.length; index += 1) {
    if (bytes[index] !== 0x1b || !matchesAt(bytes, index, RESET_JUMP)) continue;
    const jump = index + RESET_END.length;
    pieces.push(bytes.subarray(from, jump));
    from = jump + TAIL_JUMP.length;
    index = from - 1;
  }
  pieces.push(bytes.subarray(from));
  return pieces;
}

// Sequencia que leva o cursor ao inicio da linha seguinte a ultima linha da
// tela com texto, fundo ou video reverso. Com a ultima linha da tela ocupada,
// desce ao pe e quebra a linha, como a descida do Rust. Sem como ler a tela,
// devolve a propria descida.
export function belowLastDrawn(buffer, rows) {
  if (typeof buffer?.getLine !== 'function' || !Number.isInteger(buffer.baseY) || !(rows > 0)) return '\x1b[999B\r\n';
  let last = -1;
  for (let row = rows - 1; row >= 0 && last < 0; row -= 1) {
    if (drawn(buffer.getLine(buffer.baseY + row))) last = row;
  }
  return last + 1 < rows ? `\x1b[${last + 2};1H` : `\x1b[${rows};1H\r\n`;
}

function drawn(line) {
  if (!line) return false;
  if (line.translateToString(true) !== '') return true;
  if (typeof line.getCell !== 'function') return false;
  for (let column = 0; column < line.length; column += 1) {
    const cell = line.getCell(column);
    if (cell && (!cell.isBgDefault() || cell.isInverse())) return true;
  }
  return false;
}

// Tamanho do terminal quando o historico foi gravado, nos limites do PTY.
export function savedSize(saved) {
  const cols = Number(saved?.cols);
  const rows = Number(saved?.rows);
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 1) return null;
  return { cols: Math.min(cols, 500), rows: Math.min(rows, 300) };
}

// Espera o shell novo mostrar o prompt: chegou saida e ela ficou parada por
// algumas leituras. `read` devolve os bytes recebidos ate agora, ou null
// quando a sessao deixou de ser a mesma. Silencio sem saida nao comprova
// prontidao: ao fim do prazo a retomada permanece disponivel para nova tentativa.
// Conta leituras, e nao o relogio, para seguir o
// mesmo temporizador do resto do runtime.
export async function waitForPrompt(read, sleep, { pollMs = PROMPT_POLL_MS, quietPolls = PROMPT_QUIET_POLLS, maxPolls = PROMPT_MAX_POLLS } = {}) {
  let last = -1;
  let quiet = 0;
  for (let poll = 0; poll < maxPolls; poll += 1) {
    const received = read();
    if (received === null) return false;
    if (received > 0 && received === last) {
      quiet += 1;
      if (quiet >= quietPolls) return true;
    } else {
      quiet = 0;
      last = received;
    }
    await sleep(pollMs);
  }
  return false;
}

// Fila compartilhada pelas retomadas. O mesmo PTY tem uma unica operacao em
// voo; perfis distintos podem progredir sem disputar o mesmo daemon. A chave
// deve incluir a geracao do PTY, nunca somente o id visual da sessao.
export function createResumeCoordinator({ concurrency = 2 } = {}) {
  const pending = new Map();
  const queue = [];
  const profiles = new Set();
  let active = 0;
  function pump() {
    while (active < concurrency) {
      const index = queue.findIndex((job) => !profiles.has(job.profile));
      if (index < 0) return;
      const job = queue.splice(index, 1)[0];
      active += 1;
      profiles.add(job.profile);
      Promise.resolve().then(() => job.valid() ? job.run() : { status: 'cancelled' })
        .then(job.resolve, job.reject)
        .finally(() => {
          active -= 1;
          profiles.delete(job.profile);
          pending.delete(job.key);
          pump();
        });
    }
  }
  return {
    run(key, profile, run, valid = () => true) {
      if (pending.has(key)) return pending.get(key);
      let resolve, reject;
      const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
      pending.set(key, promise);
      queue.push({ key, profile, run, valid, resolve, reject });
      pump();
      return promise;
    },
    get size() { return pending.size; },
  };
}
