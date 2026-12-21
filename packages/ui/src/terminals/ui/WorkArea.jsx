// SPDX-License-Identifier: Apache-2.0
// Area central: cabecalho da sessao com nome, subtitulo, pasta e branch, o
// editor com abas quando ha arquivos abertos e o terminal real da sessao,
// com a faixa de abas de terminal quando a sessao tem mais de um.
// O terminal e adotado do runtime, nunca recriado; a divisao com o editor
// tem altura ajustavel e qualquer um dos dois pode ser maximizado.
//
// O cabecalho assina so a atividade e o explorador da sessao exibida. O
// painel do editor e memoizado e recebe as acoes num objeto estavel.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown, ChevronDown, ChevronUp, Eye, EyeOff, GitBranch, Globe, Maximize2, Minimize2, Minus, Network, PanelBottomClose, PanelLeftClose, PanelRightClose, PanelTopClose, Plus, RotateCcw, Search, X,
} from 'lucide-react';
import EditorPane from './EditorPane.jsx';
import { openDocGraphTab } from '../docgraph/tab.js';
import { STRINGS as DOCGRAPH } from '../docgraph/copy.js';
import Splitter from './Splitter.jsx';
import { accentStyle } from './SessionCard.jsx';
import SessionIcon from './SessionIcon.jsx';
import { describe, fitAndResize, hostTerminal, insertPaths, releaseTerminal, reopen, runningLabel, setEditorRatio, setMaximized } from '../runtime.js';
import { activeTerminal } from '../session-terminals.js';
import { showTabStrip } from '../terminal-tabs.js';
import TerminalTabs, { tabDomId, tabPanelId } from './TerminalTabs.jsx';
import { swapIn } from '../motion.js';
import { searchDecorations } from '../theme.js';
import { LAYOUT_LIMITS, getLayout, setLayout } from '../layout.js';
import { fs, isPreviewable, shortPath } from '../files.js';
import { openFile } from '../editor.js';
import { inside, onDrag as subscribeDrag } from '../drag.js';
import { onNativeDragDrop } from '../../lib/native.js';
import { useRuntimeEvents } from '../hooks.js';
import { openBrowserTab } from '../browser/runtime.js';
import { shortcutLabel } from '../../lib/keys.js';
import { getLocale, translate, useI18n } from '../../shared/i18n.js';

function exitLabel(terminal) {
  const base = terminal.signal
    ? translate('terminal.work.exitSignal', { signal: terminal.signal })
    : translate('terminal.work.exitCode', { code: terminal.exitCode });
  return terminal.early ? translate('terminal.work.earlyExit', { message: base }) : base;
}

// A busca e na saida do terminal ativo.
function FindBar({ terminal, onClose }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => { clearTimeout(timer); terminal.search.clearDecorations(); };
  }, [terminal]);
  const options = { incremental: true, decorations: searchDecorations() };
  const next = () => { if (query) terminal.search.findNext(query, options); };
  const previous = () => { if (query) terminal.search.findPrevious(query, options); };
  // Trocar de aba com a busca aberta procura o mesmo texto no terminal novo.
  useEffect(() => { if (query) terminal.search.findNext(query, options); else terminal.search.clearDecorations(); }, [query, terminal]);
  return (
    <div className="terminais-find" role="search">
      <Search size={13} strokeWidth={2} aria-hidden="true" />
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={translate('terminal.work.findOutput')}
        aria-label={translate('terminal.work.findOutputLabel')}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); if (event.shiftKey) previous(); else next(); }
          if (event.key === 'Escape') { event.preventDefault(); onClose(); }
        }}
      />
      <button type="button" className="terminais-pane__tool" onClick={previous} aria-label={translate('terminal.work.previous')} title={translate('terminal.work.previousShortcut')}><ChevronUp size={13} strokeWidth={2} /></button>
      <button type="button" className="terminais-pane__tool" onClick={next} aria-label={translate('terminal.work.next')} title={translate('terminal.work.nextShortcut')}><ChevronDown size={13} strokeWidth={2} /></button>
      <button type="button" className="terminais-pane__tool" onClick={onClose} aria-label={translate('terminal.explorer.closeSearch')} title={translate('terminal.work.closeSearchShortcut')}><X size={13} strokeWidth={2} /></button>
    </div>
  );
}

// Terminal que o app perdeu ao fechar. Com o historico restaurado, o aviso
// vai para a barra do pe do terminal, para o historico continuar legivel; sem
// historico, ocupa o centro. Quando um agente rodava, Reabrir o retoma.
function DisconnectedNotice({ session, terminal }) {
  const resume = terminal.saved?.resume || null;
  const action = translate(resume ? 'terminal.work.reopenResume' : 'terminal.work.openShellAt', { agent: resume?.agent, path: shortPath(session.cwd) });
  if (terminal.saved?.historyBytes > 0) {
    return (
      <div className="terminais-terminal__end" role="status">
        <span>{translate(resume ? 'terminal.work.historyRestoredResume' : 'terminal.work.historyRestoredClosed', { agent: resume?.agent })}</span>
        <span className="terminais-terminal__end-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(terminal.deviceId)} onClick={() => reopen(terminal.id)}><RotateCcw size={12} />{action}</button>
        </span>
      </div>
    );
  }
  return (
    <div className="terminais-terminal__disconnected">
      <strong>{translate('terminal.session.disconnected')}</strong>
      <span>{translate(resume ? 'terminal.work.disconnectedResume' : 'terminal.work.disconnectedDescription', { agent: resume?.agent })}</span>
      <button type="button" className="btn btn-primary btn-sm" disabled={Boolean(terminal.deviceId)} onClick={() => reopen(terminal.id)}>{action}</button>
    </div>
  );
}

// O quadro mostra o terminal ativo da sessao. Trocar de aba troca o terminal
// pelo mesmo caminho de trocar de sessao. A faixa entra antes do host, no
// mesmo lugar da arvore, entao aparecer e sumir nao remonta o host.
function TerminalPane({ session, onCloseSession, onChangeDir, findOpen, onFindClose, tabMenu = null, tabActions = null }) {
  const terminal = activeTerminal(session);
  const strip = Boolean(tabActions) && showTabStrip(session, { requested: Boolean(tabMenu) });
  const paneRef = useRef(null);
  const hostRef = useRef(null);
  const [atBottom, setAtBottom] = useState(true);
  const [dropping, setDropping] = useState(false);

  // Arraste vindo do explorador: o caminho e inserido no terminal, sem
  // executar nada. O destino e decidido pelo ponto do cursor, porque o
  // drag-and-drop do HTML nao chega a pagina dentro do app.
  useEffect(() => subscribeDrag((event) => {
    if (event.kind && event.kind !== 'path') return;
    if (event.type === 'end' || event.type === 'cancel') { setDropping(false); return; }
    const over = terminal.status === 'running' && inside(paneRef.current, event.x, event.y);
    if (event.type === 'move') { setDropping(over); return; }
    if (event.type === 'drop') {
      setDropping(false);
      if (over) insertPaths(terminal.id, [event.path]);
    }
  }), [terminal]);

  useEffect(() => {
    let disposed = false;
    let unlisten;
    setDropping(false);
    onNativeDragDrop((event) => {
      if (disposed) return;
      const pane = paneRef.current;
      // elementFromPoint tambem exclui paineis ocultos e modais sobrepostos.
      // A posicao ja chega em pontos CSS, normalizada em native.js.
      const target = event.position && document.elementFromPoint(event.position.x, event.position.y);
      const inside = terminal.status === 'running' && target && pane?.contains(target);
      setDropping(Boolean(inside && (event.type === 'enter' || event.type === 'over')));
      if (event.type === 'drop' && inside) insertPaths(terminal.id, event.paths || []);
    }).then((off) => {
      if (disposed) off();
      else unlisten = off;
    }).catch((error) => console.error('[terminais] Arraste nativo indisponível:', error));
    return () => { disposed = true; unlisten?.(); };
  }, [terminal]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    hostTerminal(terminal.id, host);
    const observer = new ResizeObserver(() => fitAndResize(terminal.id));
    observer.observe(host);
    const term = terminal.term;
    const update = () => {
      const buffer = term.buffer.active;
      const bottom = buffer.viewportY >= buffer.baseY;
      setAtBottom((current) => (current === bottom ? current : bottom));
    };
    const scroll = term.onScroll(update);
    const parsed = term.onWriteParsed(update);
    update();
    return () => {
      observer.disconnect();
      scroll.dispose();
      parsed.dispose();
      releaseTerminal(terminal.id);
    };
  }, [terminal]);

  const ended = terminal.status === 'exited';
  const failed = terminal.status === 'error';
  const disconnected = terminal.status === 'disconnected';

  // A faixa do pe, com Reabrir ou Abrir shell, fica por cima do terminal. O
  // xterm encaixa acima dela, e a ultima linha do historico nunca fica atras
  // da faixa. A altura vem da faixa, que quebra em duas linhas no painel
  // estreito. A reserva fica no elemento do proprio terminal e viaja com ele:
  // o painel e de todas as abas, e a reserva nele encolhia o shell vivo da
  // aba seguinte, que ia ao PTY duas vezes a cada troca.
  useEffect(() => {
    const pane = paneRef.current;
    const element = terminal.term.element;
    if (!pane || !element) return undefined;
    const bar = pane.querySelector(':scope > .terminais-terminal__end');
    const apply = () => {
      const space = bar ? `${Math.ceil(bar.getBoundingClientRect().height)}px` : '';
      if (element.style.getPropertyValue('--terminais-end-space') === space) return;
      if (space) element.style.setProperty('--terminais-end-space', space);
      else element.style.removeProperty('--terminais-end-space');
      fitAndResize(terminal.id);
    };
    apply();
    if (!bar) return undefined;
    const observer = new ResizeObserver(apply);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [terminal, ended, failed, disconnected, terminal.saved]);

  return (
    <div
      ref={paneRef}
      className={`terminais-terminal${dropping ? ' is-dropping' : ''}`}
      data-terminal-scope=""
      data-tabs={strip ? '' : undefined}
    >
      {strip ? <TerminalTabs session={session} menuRequest={tabMenu} actions={tabActions} /> : null}
      <div
        className="terminais-terminal__host"
        ref={hostRef}
        role={strip ? 'tabpanel' : undefined}
        id={strip ? tabPanelId(session.id) : undefined}
        aria-labelledby={strip ? tabDomId(terminal.id) : undefined}
      />
      {findOpen ? <FindBar terminal={terminal} onClose={onFindClose} /> : null}
      {!atBottom && !disconnected ? (
        <button type="button" className="terminais-terminal__tobottom" onClick={() => { terminal.term.scrollToBottom(); terminal.term.focus(); }}>
          <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
          {translate('terminal.work.goToEnd')}
        </button>
      ) : null}
      {dropping ? <div className="terminais-terminal__drop">{translate('terminal.work.dropPath')}</div> : null}
      {ended ? (
        <div className="terminais-terminal__end" role="status">
          <span>{exitLabel(terminal)}</span>
          <span className="terminais-terminal__end-actions">
            <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(terminal.deviceId)} onClick={() => reopen(terminal.id)}><RotateCcw size={12} />{translate('terminal.common.reopen')}</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => onCloseSession(session)}>{translate('terminal.work.closeSession')}</button>
          </span>
        </div>
      ) : null}
      {failed ? (
        <div className="terminais-terminal__end" role="alert">
          <span>{terminal.error}</span>
          <span className="terminais-terminal__end-actions">
            <button type="button" className="btn btn-ghost btn-sm" disabled={Boolean(session.deviceId)} onClick={() => onChangeDir(session)}>{translate('terminal.work.changeFolder')}</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => onCloseSession(session)}>{translate('terminal.work.closeSession')}</button>
          </span>
        </div>
      ) : null}
      {disconnected ? <DisconnectedNotice session={session} terminal={terminal} /> : null}
    </div>
  );
}

export default function WorkArea({
  session, layout, tabs, activeTab, editorActions, onCloseSession, onChangeDir, onToggleFocus, findOpen, onFindClose, editorFocusKey, panels = null,
  tabMenu = null, tabActions = null,
}) {
  useI18n();
  // `terminals` traz a troca de aba: o cabecalho e o quadro passam a mostrar o
  // terminal ativo novo.
  useRuntimeEvents(['activity', 'explorer', 'browser', 'terminals'], session.id);
  const bodyRef = useRef(null);
  const sectionRef = useRef(null);
  // Outra sessao no centro: o conteudo surge de novo, sem remontar nada.
  useEffect(() => { swapIn(sectionRef.current, { y: 6 }); }, [session.id]);
  const ratio = session.editor.ratio ?? layout.editorRatio;
  const maximized = session.editor.maximized;
  const hasTabs = tabs.length > 0;
  const terminal = activeTerminal(session);
  const status = describe(terminal);
  const running = runningLabel(terminal);
  const gitStatus = session.explorer.git;
  const previewable = activeTab && isPreviewable(activeTab.kind);
  const previewing = previewable && activeTab.mode === 'preview';

  const onDrag = useCallback((delta, event) => {
    const body = bodyRef.current;
    if (!body) return;
    if (delta === null) { setEditorRatio(session.id, session.editor.ratio ?? layout.editorRatio); setLayout({ editorRatio: session.editor.ratio ?? layout.editorRatio }); return; }
    const rect = body.getBoundingClientRect();
    const next = Math.min(LAYOUT_LIMITS.editorRatio.max, Math.max(LAYOUT_LIMITS.editorRatio.min, (event.clientY - rect.top) / rect.height));
    session.editor.ratio = next;
    body.style.setProperty('--terminais-ratio', String(next));
  }, [session, layout.editorRatio]);

  const changeFont = (delta) => {
    const current = getLayout().fontSize;
    setLayout({ fontSize: Math.min(LAYOUT_LIMITS.fontSize.max, Math.max(LAYOUT_LIMITS.fontSize.min, current + delta)) });
  };

  const showEditor = hasTabs && maximized !== 'terminal';
  const showTerminal = !hasTabs || maximized !== 'editor';

  // Soltar um arquivo sobre o editor abre ele numa aba, venha do explorador
  // ou do Finder. Pastas nao entram: o editor nao tem o que fazer com elas.
  const [editorDrop, setEditorDrop] = useState(false);
  const editorAt = useCallback((x, y) => {
    const editor = bodyRef.current?.querySelector('.terminais-editor');
    const node = document.elementFromPoint(x, y);
    return Boolean(editor && node && editor.contains(node));
  }, []);
  // `onDrag` aqui e o do divisor; a assinatura do arraste vem pelo alias.
  useEffect(() => subscribeDrag((event) => {
    if (event.kind && event.kind !== 'path') return;
    if (event.type === 'end' || event.type === 'cancel') { setEditorDrop(false); return; }
    const over = !event.dir && editorAt(event.x, event.y);
    if (event.type === 'move') { setEditorDrop(over); return; }
    if (event.type === 'drop') {
      setEditorDrop(false);
      if (over) openFile(session.id, event.path).catch(() => {});
    }
  }), [session, editorAt]);
  useEffect(() => {
    let disposed = false;
    let unlisten;
    setEditorDrop(false);
    const openDropped = async (paths) => {
      if (session.deviceId) return;
      for (const path of paths) {
        const stat = await fs.stat(path).catch(() => null);
        if (stat?.exists && stat.kind !== 'dir') await openFile(session.id, path).catch(() => {});
      }
    };
    onNativeDragDrop((event) => {
      if (disposed) return;
      const over = Boolean(event.position && editorAt(event.position.x, event.position.y));
      setEditorDrop(over && (event.type === 'enter' || event.type === 'over'));
      if (event.type === 'drop' && over) openDropped(event.paths || []);
    }).then((off) => {
      if (disposed) off();
      else unlisten = off;
    }).catch((error) => console.error('[terminais] Arraste nativo indisponível:', error));
    return () => { disposed = true; unlisten?.(); };
  }, [session, editorAt]);
  const browserOn = session.browser?.status === 'ready' || session.browser?.status === 'starting';
  const browserActive = activeTab?.kind === 'browser';
  const docgraphActive = activeTab?.kind === 'docgraph';

  return (
    <section className="terminais-work session-scope" ref={sectionRef} aria-label={translate('terminal.work.sessionLabel', { name: session.name })} style={accentStyle(session)}>
      <header className="terminais-work__head">
        {/* Com a coluna recolhida, quem a reabre e a faixa da borda; aqui fica
            so o recolher, para nao haver dois botoes com a mesma funcao. */}
        {panels && !panels.sessionsCollapsed ? (
          <button
            type="button"
            className="terminais-pane__tool is-on"
            onClick={panels.onToggleSessions}
            aria-expanded={true}
            aria-controls="terminais-sessions"
            aria-label={translate('terminal.session.collapse')}
            title={translate('terminal.session.collapseShortcut', { shortcut: shortcutLabel('Mod+Shift+J') })}
          >
            <PanelLeftClose size={16} strokeWidth={1.75} />
          </button>
        ) : null}
        <span className={`dot terminais-work__dot terminais-work__dot--${status.tone}${status.animated ? ' is-working' : ''}`} aria-hidden="true" />
        <SessionIcon session={session} size={15} className="terminais-work__icon" />
        <span className="terminais-work__name">{session.name}</span>
        {session.subtitle ? <span className="terminais-work__subtitle">{session.subtitle}</span> : null}
        <span className="terminais-work__path" title={session.cwd}>{shortPath(terminal.activity?.shellCwd || session.cwd)}</span>
        {gitStatus?.isRepo ? (
          <span className="terminais-work__branch" title={gitStatus.changes?.length ? translate(gitStatus.changes.length === 1 ? 'terminal.work.changedFile' : 'terminal.work.changedFiles', { count: gitStatus.changes.length.toLocaleString(getLocale()) }) : translate('terminal.work.noChanges')}>
            <GitBranch size={12} strokeWidth={2} aria-hidden="true" />
            {gitStatus.detached ? translate('terminal.work.detachedHead') : gitStatus.branch}
            {gitStatus.changes?.length ? <em>{gitStatus.changes.length.toLocaleString(getLocale())}</em> : null}
          </span>
        ) : null}
        {running ? <span className={`terminais-work__running${running.agent ? ' is-agent' : ''}`}>{running.text}</span> : null}
        <span className="terminais-pane__spacer" />
        <div className="terminais-work__actions">
          <button type="button" className={`terminais-pane__tool${browserOn || browserActive ? ' is-on' : ''}`} disabled={Boolean(session.deviceId)} onClick={() => openBrowserTab(session.id)} aria-pressed={browserActive} title={translate(browserOn ? 'terminal.browser.currentOpen' : 'terminal.browser.openSession', { shortcut: shortcutLabel('Mod+Shift+B') })} aria-label="Dev Browser"><Globe size={14} strokeWidth={1.75} /></button>
          <button type="button" className={`terminais-pane__tool${docgraphActive ? ' is-on' : ''}`} disabled={Boolean(session.deviceId)} onClick={() => openDocGraphTab(session.id)} aria-pressed={docgraphActive} title={translate(docgraphActive ? 'terminal.docgraph.openTitleOn' : 'terminal.docgraph.openTitle', { shortcut: shortcutLabel('Mod+Shift+D') })} aria-label={DOCGRAPH.name}><Network size={14} strokeWidth={1.75} /></button>
          {previewable ? (
            <button type="button" className={`terminais-pane__tool${previewing ? ' is-on' : ''}`} onClick={() => editorActions.togglePreview(activeTab)} aria-pressed={previewing} title={translate(previewing ? 'terminal.editor.backToCode' : activeTab.kind === 'html' ? 'terminal.editor.previewHtml' : activeTab.kind === 'csv' ? 'terminal.editor.previewTable' : 'terminal.editor.previewMarkdown')} aria-label={translate('terminal.editor.preview')}>{previewing ? <EyeOff size={14} strokeWidth={1.75} /> : <Eye size={14} strokeWidth={1.75} />}</button>
          ) : null}
          {hasTabs ? (
            <>
              <button type="button" className={`terminais-pane__tool${maximized === 'editor' ? ' is-on' : ''}`} onClick={() => setMaximized(session.id, 'editor')} aria-pressed={maximized === 'editor'} title={translate(maximized === 'editor' ? 'terminal.editor.backToSplit' : 'terminal.editor.maximize')} aria-label={translate('terminal.editor.maximize')}><PanelBottomClose size={14} strokeWidth={1.75} /></button>
              <button type="button" className={`terminais-pane__tool${maximized === 'terminal' ? ' is-on' : ''}`} onClick={() => setMaximized(session.id, 'terminal')} aria-pressed={maximized === 'terminal'} title={translate(maximized === 'terminal' ? 'terminal.editor.backToSplit' : 'terminal.work.maximizeTerminal')} aria-label={translate('terminal.work.maximizeTerminal')}><PanelTopClose size={14} strokeWidth={1.75} /></button>
              <span className="terminais-work__sep" aria-hidden="true" />
            </>
          ) : null}
          <button type="button" className="terminais-pane__tool" onClick={() => changeFont(-1)} title={translate('terminal.work.decreaseFontShortcut', { shortcut: shortcutLabel('Mod+Minus') })} aria-label={translate('terminal.work.decreaseFont')}><Minus size={14} strokeWidth={1.75} /></button>
          <span className="terminais-work__font" aria-live="polite">{layout.fontSize.toLocaleString(getLocale())}</span>
          <button type="button" className="terminais-pane__tool" onClick={() => changeFont(1)} title={translate('terminal.work.increaseFontShortcut', { shortcut: shortcutLabel('Mod+Equal') })} aria-label={translate('terminal.work.increaseFont')}><Plus size={14} strokeWidth={1.75} /></button>
          <span className="terminais-work__sep" aria-hidden="true" />
          <button type="button" className={`terminais-pane__tool${layout.focus ? ' is-on' : ''}`} onClick={onToggleFocus} aria-pressed={layout.focus} title={translate(layout.focus ? 'terminal.work.exitFocus' : 'terminal.work.focusMode')} aria-label={translate('terminal.work.focusMode')}>{layout.focus ? <Minimize2 size={14} strokeWidth={1.75} /> : <Maximize2 size={14} strokeWidth={1.75} />}</button>
          {panels && !panels.explorerCollapsed ? (
            <button
              type="button"
              className="terminais-pane__tool is-on"
              onClick={panels.onToggleExplorer}
              aria-expanded={true}
              aria-controls="terminais-explorer"
              aria-label={translate('terminal.explorer.collapseFiles')}
              title={translate('terminal.explorer.collapseFilesShortcut', { shortcut: shortcutLabel('Mod+Shift+E') })}
            >
              <PanelRightClose size={16} strokeWidth={1.75} />
            </button>
          ) : null}
        </div>
      </header>
      <div
        className={`terminais-work__body${showEditor && showTerminal ? ' is-split' : ''}${showEditor && !showTerminal ? ' is-editor-only' : ''}`}
        ref={bodyRef}
        style={{ '--terminais-ratio': ratio }}
      >
        {showEditor ? (
          <EditorPane session={session} tabs={tabs} activeTab={activeTab} actions={editorActions} focusKey={editorFocusKey} dropping={editorDrop} />
        ) : null}
        {showEditor && showTerminal ? (
          <Splitter
            orientation="horizontal"
            label={translate('terminal.editor.height')}
            onDrag={onDrag}
            onReset={() => { session.editor.ratio = LAYOUT_LIMITS.editorRatio.default; setEditorRatio(session.id, LAYOUT_LIMITS.editorRatio.default); }}
            onStep={(step) => { const next = Math.min(LAYOUT_LIMITS.editorRatio.max, Math.max(LAYOUT_LIMITS.editorRatio.min, ratio + step / 600)); setEditorRatio(session.id, next); }}
          />
        ) : null}
        {showTerminal ? (
          <TerminalPane
            session={session}
            onCloseSession={onCloseSession}
            onChangeDir={onChangeDir}
            findOpen={findOpen}
            onFindClose={onFindClose}
            tabMenu={tabMenu}
            tabActions={tabActions}
          />
        ) : null}
      </div>
    </section>
  );
}

// Botao da toolbar da casca, por portal no slot de acoes da secao.
export function ToolbarSlot({ children }) {
  const [slot, setSlot] = useState(null);
  useEffect(() => { setSlot(document.getElementById('mac-toolbar-slot')); }, []);
  return slot ? createPortal(children, slot) : null;
}
