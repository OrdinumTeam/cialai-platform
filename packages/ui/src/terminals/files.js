// SPDX-License-Identifier: Apache-2.0
// Ponte do estudio com o sistema de arquivos e o Git do Rust, mais as
// utilidades puras de caminho: abreviar, tornar relativo, citar para o shell
// e classificar por extensao. Nada aqui guarda estado; o runtime e os
// componentes chamam e decidem.

import { invoke, isTauri } from '../lib/native.js';
import { platform } from '../lib/platform.js';
import { getLocale, translate } from '../shared/i18n.js';
import { baseName, dirName, isAbsolutePath, isInsideWith, joinPath, pathRoot, portablePath } from '../lib/paths.js';
import { canConvertToPdf, extensionOf, fileKind, isPreviewable, isViewerKind, languageAlias } from './kinds.js';
import { buildDemoScan } from './docgraph/fixture.js';
import { demoParam } from '../lib/demo.js';

export { canConvertToPdf, extensionOf, fileKind, isPreviewable, isViewerKind, languageAlias };
export { baseName, dirName, isAbsolutePath, joinPath, pathRoot, portablePath };

/* ── invokes ──────────────────────────────────────────────────────── */

function messageOf(error) {
  if (!error) return translate('terminal.common.unknownError');
  if (typeof error === 'string') return error;
  if (error.message) return error.message;
  return String(error);
}

// Erros dos comandos de arquivo chegam como { code, message }. Aqui viram
// Error com `code`, para a interface reagir ao conflito e ao binario.
export class FsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code || 'io';
  }
}

function demoMode() {
  return demoParam('terminais') === 'demo';
}

async function call(command, args) {
  if (demoMode()) return demoCall(command, args);
  if (!isTauri()) throw new FsError('unavailable', translate('terminal.common.desktopOnly'));
  try {
    return await invoke(command, args);
  } catch (error) {
    if (error && typeof error === 'object' && error.code) throw new FsError(error.code, error.message);
    throw new FsError('io', messageOf(error));
  }
}

/* ── fixtures para capturas fora do Tauri ─────────────────────────── */

const DEMO_TREE = {
  '': [['dir', '.github'], ['dir', 'apps'], ['dir', 'docs'], ['dir', 'packages'], ['dir', 'tools'], ['file', '.gitignore'], ['file', 'package-lock.json'], ['file', 'package.json'], ['file', 'README.md']],
  'packages': [['dir', 'protocol'], ['dir', 'ui']],
  'packages/ui': [['dir', 'scripts'], ['dir', 'src'], ['file', 'package.json']],
  'packages/ui/src': [['dir', 'components'], ['dir', 'desktop'], ['dir', 'lib'], ['dir', 'mobile'], ['dir', 'terminals'], ['dir', 'views'], ['file', 'styles.css']],
  'packages/ui/src/terminals': [['dir', 'browser'], ['dir', 'ui'], ['file', 'editor.js'], ['file', 'files.js'], ['file', 'layout.js'], ['file', 'runtime.js'], ['file', 'theme.js']],
};

function demoCall(command, args) {
  const root = '/Users/exemplo/Projects/cialai-platform';
  if (command === 'fs_list_dir') {
    const relative = relativePath(root, args.path);
    const rows = DEMO_TREE[relative === '.' ? '' : relative] || [];
    return {
      path: args.path,
      total: rows.length,
      truncated: false,
      entries: rows.map(([kind, name]) => ({ name, path: joinPath(args.path, name), kind, targetKind: null, size: kind === 'dir' ? 0 : 2048, modifiedMs: Date.now(), hidden: name.startsWith('.') })),
    };
  }
  if (command === 'git_status') {
    return { isRepo: true, root, branch: 'main', detached: false, upstream: 'origin/main', ahead: 2, behind: 0, truncated: false, changes: [
      { path: 'frontend/src/terminals/runtime.js', status: 'modified', staged: false, worktree: true },
      { path: 'frontend/src/views/Terminais.css', status: 'modified', staged: false, worktree: true },
      { path: 'docs/application/terminais.md', status: 'untracked', staged: false, worktree: true },
    ] };
  }
  if (command === 'fs_read_text') return { path: args.path, content: translate('terminal.demo.fileContent'), size: 32, modifiedMs: Date.now(), lineEnding: 'lf' };
  if (command === 'fs_stat') return { path: args.path, exists: true, kind: 'file', size: 32, modifiedMs: Date.now() };
  // Uma planilha pequena em CSV: o SheetJS le como planilha e a captura
  // mostra a tabela.
  if (command === 'fs_read_bytes') return new TextEncoder().encode(translate('terminal.demo.sheet')).buffer;
  if (command === 'office_convert') throw new FsError('unavailable', translate('terminal.common.desktopOnly'));
  if (command === 'fs_find') return { root, items: [], truncated: false };
  if (command === 'fs_watch') return 1;
  if (command === 'docgraph_scan') return buildDemoScan(args.root, '', args.scope);
  if (command === 'docgraph_cancel') return false;
  if (command === 'fs_rename' || command === 'fs_copy') return { path: args.to, exists: true, kind: 'file', size: 32, modifiedMs: Date.now() };
  return undefined;
}

export const fs = {
  listDir: (path, limit) => call('fs_list_dir', { path, limit }),
  stat: (path) => call('fs_stat', { path }),
  readText: (path) => call('fs_read_text', { path }),
  writeText: (path, content, expectedModifiedMs) => call('fs_write_text', { path, content, expectedModifiedMs: expectedModifiedMs ?? null }),
  readImage: (path) => call('fs_read_image', { path }),
  // Bytes crus, para as previas que o webview monta; chega como ArrayBuffer.
  readBytes: (path) => call('fs_read_bytes', { path }),
  createFile: (path) => call('fs_create_file', { path }),
  createDir: (path) => call('fs_create_dir', { path }),
  rename: (from, to) => call('fs_rename', { from, to }),
  copy: (from, to) => call('fs_copy', { from, to }),
  trash: (path) => call('fs_trash', { path }),
  find: (root, query, limit) => call('fs_find', { root, query, limit }),
  reveal: (path) => call('fs_reveal', { path }),
  openDefault: (path) => call('fs_open_default', { path }),
  watch: (path) => call('fs_watch', { path }),
  unwatch: (id) => call('fs_unwatch', { id }),
};

// Varredura do grafo da documentacao. `scope` e `docs` ou `project`. `cancel`
// aceita token nulo, que cancela o pedido em andamento seja qual for.
export const docgraph = {
  scan: (key, token, root, scope = 'docs') => call('docgraph_scan', { key, token, root, scope }),
  cancel: (key, token) => call('docgraph_cancel', { key, token: token ?? null }),
};

export const git = {
  status: (dir) => call('git_status', { dir }),
  diff: (root, path) => call('git_diff', { root, path }),
};

// Conversao de documentos para PDF pelo LibreOffice, com cache no Rust.
export const office = {
  convert: (path, force = false) => call('office_convert', { path, force }),
};

export function nativeAvailable() {
  return isTauri();
}

/* ── caminhos ─────────────────────────────────────────────────────── */

export function displayPath(path) {
  const value = portablePath(path);
  return platform().os === 'windows' ? value.replace(/\//g, '\\') : value;
}

// ~ no lugar da pasta real do usuario, em qualquer sistema.
export function shortPath(path) {
  const value = portablePath(path);
  const home = portablePath(platform().home).replace(/\/+$/, '');
  const short = home && value === home ? '~' : home && value.startsWith(`${home}/`) ? `~${value.slice(home.length)}` : value;
  return displayPath(short);
}

// Versao curta para um card: as duas ultimas pastas, com ~ na frente quando
// o caminho esta dentro da pasta do usuario.
export function compactPath(path) {
  const short = portablePath(shortPath(path));
  const parts = short.split('/').filter(Boolean);
  if (parts.length <= 3) return short;
  return `${parts[0] === '~' ? '~/…/' : '…/'}${parts.slice(-2).join('/')}`;
}

// Nome livre numa pasta, no estilo do Finder: `nota.md`, depois
// `nota copy.md` e `nota copy 2.md`. Usado ao copiar, quando o nome de
// origem ja existe no destino; mover com nome ocupado continua sendo erro.
export async function freeName(dir, name) {
  const base = String(name || 'arquivo');
  const index = base.lastIndexOf('.');
  const stem = index > 0 ? base.slice(0, index) : base;
  const extension = index > 0 ? base.slice(index) : '';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    let candidate = base;
    if (attempt === 1) candidate = `${stem} copy${extension}`;
    else if (attempt > 1) candidate = `${stem} copy ${attempt}${extension}`;
    const info = await fs.stat(joinPath(dir, candidate)).catch(() => null);
    if (!info || !info.exists) return candidate;
  }
  return `${stem} ${Date.now()}${extension}`;
}

// No Windows o sistema de arquivos não diferencia maiúsculas, então
// `C:/Users` e `c:/users` são a mesma pasta e precisam comparar como iguais.
function fold(value) {
  return platform().os === 'windows' ? value.toLowerCase() : value;
}

export function isInside(root, path) {
  return isInsideWith(root, path, fold);
}

export function relativePath(root, path) {
  if (!isInside(root, path)) return null;
  const base = portablePath(root).replace(/\/+$/, '');
  const rest = portablePath(path).slice(base.length).replace(/^\/+/, '');
  return rest || '.';
}

export function shellQuote(path, flavor = platform().defaultShellFlavor) {
  const text = String(path ?? '');
  if (flavor === 'cmd') {
    if (text === '') return '""';
    if (/^[A-Za-z0-9_./\\~+@%:,=-]+$/.test(text) && !/^[=~-]/.test(text)) return text;
    return `"${text.replace(/"/g, '""')}"`;
  }
  if (text === '') return "''";
  if (/^[A-Za-z0-9_./~+@%:,=-]+$/.test(text) && !/^[=~-]/.test(text)) return text;
  if (flavor === 'powershell') return `'${text.replace(/'/g, "''")}'`;
  return `'${text.replace(/'/g, "'\\''")}'`;
}

/* ── tipos de arquivo: ver kinds.js ───────────────────────────────── */

/* ── formatacao ───────────────────────────────────────────────────── */

export function fmtMemory(bytes) {
  const value = Number(bytes || 0);
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  if (value < 1024 * 1024 * 1024) return `${Math.round(value / (1024 * 1024))} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// CPU do card em relacao a maquina inteira, pela COR-5 da 0.8.1. O Rust mede
// como porcentagem de um nucleo; com `cores`, a tela divide por ele e fica de
// 0 a 100%. Sem o numero de nucleos, mostra o valor em nucleos, e nunca uma
// porcentagem acima de 100.
export function fmtCpu(percent, cores) {
  if (percent == null || !Number.isFinite(percent)) return null;
  const count = Number(cores);
  if (!(Number.isInteger(count) && count > 0)) return fmtCores(percent);
  return fmtPercent(Math.min(100, Math.max(0, percent) / count));
}

// Valor em nucleos, com uma casa: 449% vira 4,5 nucleos.
export function fmtCores(percent) {
  if (percent == null || !Number.isFinite(percent)) return null;
  const value = Math.max(0, percent) / 100;
  const text = value.toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return translate(value <= 1 ? 'terminal.metrics.coresOne' : 'terminal.metrics.coresMany', { value: text });
}

function fmtPercent(percent) {
  const value = Math.max(0, percent);
  if (value < 0.5) return '0%';
  if (value < 10) return `${value.toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  return `${Math.round(value)}%`;
}

// Porcentagem do plano: inteiro, com virgula so abaixo de 10%, para o card
// nao piscar entre 3% e 4% a cada leitura.
export function fmtPlan(percent) {
  const value = Math.max(0, Number(percent) || 0);
  if (value > 0 && value < 10) return `${value.toLocaleString(getLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`;
  return `${Math.round(value)}%`;
}

// Custo estimado da sessao do agente em dolares, com centavos ate dez e
// inteiro depois; abaixo de meio centavo mostra o menor valor legivel.
export function fmtCost(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0) return null;
  if (value < 0.005) return (0).toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (value < 10) return value.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return value.toLocaleString(getLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}

// Quando a janela do plano renova, em linguagem de relogio: hoje mostra a
// hora, outro dia mostra dia e hora.
export function fmtResetAt(ms) {
  if (!ms) return null;
  const date = new Date(Number(ms));
  if (Number.isNaN(date.getTime())) return null;
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const locale = getLocale();
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return translate('terminal.plan.todayAt', { time });
  const formattedDate = date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
  return translate('terminal.plan.dateAt', { date: formattedDate, time });
}

export function fmtElapsed(ms) {
  const total = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
}
