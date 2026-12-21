// SPDX-License-Identifier: Apache-2.0
// Faixa de abas de terminal no quadro do terminal do computador, pela decisão
// 082, pelo documento 18 e pelo protótipo aprovado. Só aparece com mais de um
// terminal ou quando a pessoa pede uma aba; a sessão de um terminal fica como
// sempre foi.
//
// Cada aba mostra o ícone do agente, o título e a marca de estado. O título
// vem de `tabTitle`, sempre como texto, e o estado de `terminalState`, nunca
// do título. O botão mais abre o menu de aba nova, com uma letra por item.
// Dois cliques renomeiam, arrastar reordena e o botão direito abre as ações
// da aba. Fechar passa pelo estúdio, que confirma quando há processo em
// primeiro plano e fecha a sessão na última aba.
//
// Desempenho: a faixa assina só `terminals` da própria sessão e cada aba só o
// `terminal` da própria tag, redesenhando quando o que mostra muda. A saída de
// uma aba não redesenha as outras, a faixa nem o card vizinho. Nenhum
// temporizador por aba, e trocar de aba não recria o xterm.

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderPlus, Pencil, Plus, RotateCcw, X } from 'lucide-react';
import { hasBridge, invoke } from '../../lib/native.js';
import { activateTerminal, focusSelected, isDemo, moveTerminal, renameTerminal, reopenClosedTerminal, sessionPlan } from '../runtime.js';
import { sessionTerminals } from '../session-terminals.js';
import { dropIndex, stripEvents, tabAgentKind, tabNumber, tabUsage } from '../terminal-tabs.js';
import { terminalEvents } from '../card-watch.js';
import { fmtPlan } from '../files.js';
import { tabShortcutCombo } from '../shortcut-actions.js';
import { beginDrag, inside, onDrag, wasDragged } from '../drag.js';
import { currentOs, label as keyLabel, shortcutLabel } from '../../lib/keys.js';
import { translate, useI18n } from '../../shared/i18n.js';
import { agentLabel, TerminalGlyph, terminalLook, TerminalStateMark, useWatched } from './TerminalChips.jsx';
import { openTab, tabAccount } from './PhoneTabSheets.jsx';
import ActivityIndicator from './ActivityIndicator.jsx';
import Menu, { anchorFromElement, anchorFromEvent } from './Menu.jsx';
import { accentStyle } from './SessionCard.jsx';
import '../../views/terminal-tabs.css';

const SHELL = 'shell';
const KINDS = Object.freeze(['claude', 'codex', SHELL]);
// Letra de cada item do menu do mais.
const ACCESS = Object.freeze({ claude: 'c', codex: 'x', [SHELL]: 't', elsewhere: 'n', reopen: 'r' });

// Ícones dos itens de menu: o Menu desenha `icon` como componente.
const GLYPH_ICONS = Object.freeze(Object.fromEntries(KINDS.map((kind) => [kind, function GlyphIcon({ size = 14 }) {
  return <TerminalGlyph kind={kind} size={size} className="terminais-menu__glyph" />;
}])));

export const tabDomId = (tag) => `terminais-termtab-${tag}`;
export const tabPanelId = (sessionId) => `terminais-termpanel-${sessionId}`;

function kindLabel(kind) {
  return kind === SHELL ? translate('terminal.tabs.shell') : agentLabel(kind);
}

// Contas lidas por último, para o menu abrir já com elas enquanto relê.
let lastProfiles = null;

function useProfiles() {
  const [profiles, setProfiles] = useState(() => (!hasBridge() || isDemo() ? [] : lastProfiles));
  const refresh = useCallback(() => {
    if (!hasBridge() || isDemo()) { setProfiles([]); return; }
    invoke('agent_profiles')
      .then((list) => { lastProfiles = Array.isArray(list) ? list : []; setProfiles(lastProfiles); })
      .catch(() => setProfiles((current) => current || []));
  }, []);
  return [profiles, refresh];
}


// Campo de renomear no lugar do título. Ativar a aba leva o teclado ao
// terminal pelo runtime, às vezes depois de o campo abrir. Perder o foco para
// o xterm sem clique nem tecla da pessoa é esse movimento, e não confirma: o
// campo pega o foco de volta. Clicar no terminal confirma, como em qualquer
// outro lugar.
const USER_INTENT_MS = 250;

function RenameField({ initial, onDone }) {
  const [value, setValue] = useState(initial);
  const ref = useRef(null);
  const done = useRef(false);
  const userAt = useRef(0);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
    const mark = () => { userAt.current = Date.now(); };
    window.addEventListener('pointerdown', mark, true);
    window.addEventListener('keydown', mark, true);
    return () => {
      window.removeEventListener('pointerdown', mark, true);
      window.removeEventListener('keydown', mark, true);
    };
  }, []);
  const finish = (commit) => {
    if (done.current) return;
    done.current = true;
    onDone(commit ? value : null);
  };
  return (
    <input
      ref={ref}
      className="terminais-termtab__input"
      value={value}
      maxLength={80}
      spellCheck={false}
      autoCorrect="off"
      autoCapitalize="off"
      aria-label={translate('terminal.tabs.renameLabel')}
      onChange={(event) => setValue(event.target.value)}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') { event.preventDefault(); finish(true); }
        if (event.key === 'Escape') { event.preventDefault(); finish(false); }
      }}
      onBlur={(event) => {
        if (event.relatedTarget?.closest?.('.xterm') && Date.now() - userAt.current > USER_INTENT_MS) {
          setTimeout(() => { ref.current?.focus(); ref.current?.select(); }, 0);
          return;
        }
        finish(true);
      }}
    />
  );
}

const TerminalTab = memo(function TerminalTab({ terminal, cwd, active, number, panelId, renaming, dragging, drop, handlers }) {
  useI18n();
  const matches = useMemo(() => terminalEvents(terminal.id), [terminal.id]);
  const look = terminalLook(terminal, cwd);
  // O uso do plano entra na chave pelo inteiro: a aba redesenha quando o
  // número muda, não a cada leitura do Rust, ABA-22.
  const usage = tabUsage(terminal, terminal.activity?.agent ? sessionPlan(terminal.activity) : null);
  const usageKey = (value) => (value ? `${value.percent}${value.stale ? 's' : ''}` : '');
  useWatched(matches, `${look.key}|${usageKey(usage)}`, () => `${terminalLook(terminal, cwd).key}|${usageKey(tabUsage(terminal, terminal.activity?.agent ? sessionPlan(terminal.activity) : null))}`);
  const combo = number ? tabShortcutCombo('number', currentOs(), number) : null;
  const usageText = usage ? translate('terminal.tabs.usage', { percent: fmtPlan(usage.percent) }) : null;
  const label = usageText ? `${look.label}, ${usageText}` : look.label;
  const tip = combo ? `${label}, ${keyLabel(combo)}` : label;
  const classes = ['terminais-termtab', `terminais-termtab--${look.state}`];
  if (active) classes.push('is-active');
  if (dragging) classes.push('is-dragging');
  if (drop) classes.push(`is-drop-${drop}`);
  if (renaming) classes.push('is-renaming');
  return (
    <div
      role="tab"
      id={tabDomId(terminal.id)}
      aria-selected={active}
      aria-controls={panelId}
      aria-label={label}
      tabIndex={active ? 0 : -1}
      className={classes.join(' ')}
      data-terminal-tab={terminal.id}
      title={renaming ? undefined : tip}
      onMouseDown={(event) => handlers.mouseDown(event, terminal, look.title)}
      onClick={(event) => handlers.select(event, terminal)}
      onDoubleClick={() => handlers.rename(terminal)}
      onContextMenu={(event) => handlers.context(event, terminal)}
      onAuxClick={(event) => { if (event.button === 1) { event.preventDefault(); handlers.close(terminal); } }}
    >
      <TerminalGlyph kind={look.kind} size={14} className="terminais-termtab__glyph" />
      {renaming
        ? <RenameField initial={terminal.customTitle ? terminal.title : look.title} onDone={(value) => handlers.renameDone(terminal, look.title, value)} />
        : <span className="terminais-termtab__title">{look.title}</span>}
      {usage && !renaming ? <span className={`terminais-termtab__usage${usage.stale ? ' is-stale' : ''}`} aria-hidden="true">{fmtPlan(usage.percent)}</span> : null}
      <TerminalStateMark look={look} className="terminais-termtab__mark" />
      <button
        type="button"
        className="terminais-termtab__close"
        tabIndex={-1}
        aria-label={translate('terminal.tabs.closeNamed', { name: look.title })}
        title={translate('terminal.tabs.close')}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => { event.stopPropagation(); handlers.close(terminal); }}
      >
        <X size={12} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
});

// `menuRequest` muda quando ⌘T pede o menu do mais. `actions` é estável:
// `requestClose(session, terminal)`, `newSessionElsewhere()` e `onMenuDone()`.
function TerminalTabs({ session, menuRequest = null, actions }) {
  useI18n();
  const [profiles, refreshProfiles] = useProfiles();
  const [menu, setMenu] = useState(null);
  const menuRef = useRef(null);
  menuRef.current = menu;
  const [renamingId, setRenamingId] = useState(null);
  const [drag, setDrag] = useState(null);
  const listRef = useRef(null);
  const addRef = useRef(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const terminals = sessionTerminals(session);
  const panelId = tabPanelId(session.id);
  const os = currentOs();

  // A faixa redesenha nos eventos de abas da própria sessão: abrir, fechar,
  // renomear, reordenar e trocar a ativa.
  const stripMatches = useMemo(() => stripEvents(session.id), [session.id]);
  useWatched(stripMatches, '', () => '');

  // Ativar uma aba leva o teclado ao terminal, no runtime e de novo quando o
  // quadro hospeda o terminal novo. Com as setas na faixa, o foco volta à aba
  // depois desse commit: o efeito do quadro, que é o pai, roda depois deste.
  const pendingFocus = useRef(null);
  useEffect(() => {
    const tag = pendingFocus.current;
    if (!tag || tag !== session.activeTerminalId) return undefined;
    pendingFocus.current = null;
    const timer = setTimeout(() => focusTab(tag), 0);
    return () => clearTimeout(timer);
  });

  const focusTab = useCallback((tag) => {
    const node = listRef.current?.querySelector(`[data-terminal-tab="${tag}"]`);
    node?.focus();
    node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, []);

  const openPlus = useCallback(() => {
    refreshProfiles();
    setMenu({ kind: 'plus' });
  }, [refreshProfiles]);

  useEffect(() => { if (menuRequest) openPlus(); }, [menuRequest?.key]);

  // A aba ativa fica à vista quando muda por atalho ou pelo card.
  const activeId = session.activeTerminalId;
  useEffect(() => {
    const node = listRef.current?.querySelector(`[data-terminal-tab="${activeId}"]`);
    node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  const closeMenu = useCallback(() => {
    if (menuRef.current?.kind === 'plus') actions.onMenuDone?.();
    setMenu(null);
    setTimeout(() => {
      const focused = document.activeElement;
      if (!focused || focused === document.body) focusSelected();
    }, 40);
  }, [actions]);

  const open = useCallback((kind) => {
    const target = sessionRef.current;
    const tag = openTab(target, kind, profiles);
    if (tag) setTimeout(focusSelected, 30);
  }, [profiles]);

  const reopen = useCallback(() => {
    const tag = reopenClosedTerminal(sessionRef.current.id);
    if (tag) setTimeout(focusSelected, 30);
  }, []);

  // Alvo de soltar: a aba sob o cursor e a metade dela. Depois da última aba,
  // ainda dentro da faixa, vale o fim.
  const targetAt = useCallback((x, y) => {
    const list = listRef.current;
    if (!list || !inside(list, x, y)) return null;
    const node = document.elementFromPoint(x, y)?.closest?.('[data-terminal-tab]');
    if (node && list.contains(node)) {
      const rect = node.getBoundingClientRect();
      return { id: node.getAttribute('data-terminal-tab'), after: x > rect.left + rect.width / 2 };
    }
    const last = sessionTerminals(sessionRef.current).at(-1);
    return last ? { id: last.id, after: true } : null;
  }, []);

  useEffect(() => onDrag((event) => {
    if (event.kind !== 'terminal') return;
    const order = sessionTerminals(sessionRef.current).map((terminal) => terminal.id);
    if (!order.includes(event.id)) return;
    if (event.type === 'end' || event.type === 'cancel') { setDrag(null); return; }
    const target = targetAt(event.x, event.y);
    const index = target ? dropIndex(order, event.id, target.id, target.after) : null;
    if (event.type === 'move') {
      const mark = index == null ? null : target;
      setDrag((current) => (current?.id === event.id && current?.target?.id === mark?.id && current?.target?.after === mark?.after ? current : { id: event.id, target: mark }));
      return;
    }
    if (event.type === 'drop') {
      setDrag(null);
      if (index != null) moveTerminal(event.id, index);
    }
  }), [targetAt]);

  const handlers = useMemo(() => ({
    mouseDown: (event, terminal, title) => {
      if (event.button !== 0 || event.target.closest?.('.terminais-termtab__close, .terminais-termtab__input')) return;
      beginDrag(event, { kind: 'terminal', id: terminal.id, label: title });
    },
    select: (event, terminal) => {
      if (wasDragged()) return;
      activateTerminal(terminal.id);
      // Clique leva o teclado ao terminal; Enter e as setas ficam na faixa.
      if (event.detail > 0) focusSelected();
    },
    rename: (terminal) => setRenamingId(terminal.id),
    renameDone: (terminal, automatic, value) => {
      setRenamingId(null);
      if (value != null) {
        const next = value.trim();
        // Confirmar sem mexer não congela o título automático.
        if (terminal.customTitle || next !== automatic) renameTerminal(terminal.id, next);
      }
      setTimeout(focusSelected, 30);
    },
    context: (event, terminal) => {
      event.preventDefault();
      setMenu({ kind: 'tab', tag: terminal.id, anchor: anchorFromEvent(event) });
    },
    close: (terminal) => actions.requestClose(sessionRef.current, terminal),
  }), [actions]);

  // Teclado na faixa: setas e Home e End andam e ativam, Enter leva ao
  // terminal, F2 renomeia, Delete fecha e a tecla de menu abre as ações.
  const onKeyDown = (event) => {
    const tag = event.target?.getAttribute?.('data-terminal-tab');
    if (!tag) return;
    const list = sessionTerminals(session);
    const index = list.findIndex((terminal) => terminal.id === tag);
    let next = null;
    if (event.key === 'ArrowRight') next = list[(index + 1) % list.length];
    else if (event.key === 'ArrowLeft') next = list[(index - 1 + list.length) % list.length];
    else if (event.key === 'Home') next = list[0];
    else if (event.key === 'End') next = list.at(-1);
    if (next) {
      event.preventDefault();
      pendingFocus.current = next.id;
      activateTerminal(next.id);
      focusTab(next.id);
      return;
    }
    const terminal = list[index];
    if (!terminal) return;
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activateTerminal(tag); focusSelected(); }
    else if (event.key === 'F2') { event.preventDefault(); setRenamingId(tag); }
    else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); handlers.close(terminal); }
    else if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      setMenu({ kind: 'tab', tag, anchor: anchorFromElement(event.target, { align: 'left' }) });
    }
  };

  const kindItem = (kind, label = kindLabel(kind), { access = true } = {}) => {
    const agent = kind !== SHELL;
    const loading = agent && !isDemo() && hasBridge() && profiles === null;
    const missing = agent && !isDemo() && hasBridge() && profiles !== null && !tabAccount(profiles, kind);
    let hint;
    if (loading) hint = translate('terminal.profiles.loading');
    else if (missing) hint = translate('terminal.tabs.noAccount');
    return { id: `new:${kind}`, label, icon: GLYPH_ICONS[kind], accessKey: access ? ACCESS[kind] : undefined, hint, disabled: loading || missing, run: () => open(kind) };
  };

  let menuNode = null;
  if (menu?.kind === 'plus' && addRef.current) {
    const closed = session.closedTerminals?.length || 0;
    const reopenCombo = tabShortcutCombo('reopen', os);
    const items = [
      { heading: translate('terminal.tabs.menuTitle', { name: session.name }) },
      ...KINDS.map((kind) => kindItem(kind)),
      { separator: true },
      { id: 'elsewhere', label: translate('terminal.tabs.newSessionElsewhere'), icon: FolderPlus, accessKey: ACCESS.elsewhere, run: () => actions.newSessionElsewhere() },
      closed ? { id: 'reopen', label: translate('terminal.tabs.reopen'), icon: RotateCcw, accessKey: ACCESS.reopen, hint: reopenCombo ? keyLabel(reopenCombo, os) : undefined, run: reopen } : null,
    ];
    // O mais fica logo depois da última aba: o menu cresce para a direita
    // dele e o Menu o traz de volta quando passaria da janela.
    menuNode = <Menu anchor={anchorFromElement(addRef.current, { align: 'left' })} items={items} onClose={closeMenu} label={translate('terminal.tabs.menuLabel')} style={accentStyle(session)} className="session-scope terminais-termtabs__menu" />;
  } else if (menu?.kind === 'tab') {
    const terminal = terminals.find((item) => item.id === menu.tag);
    if (terminal) {
      const look = terminalLook(terminal, session.cwd);
      const kind = tabAgentKind(terminal) || SHELL;
      const items = [
        { heading: look.title },
        { id: 'rename', label: translate('terminal.tabs.rename'), icon: Pencil, run: () => setRenamingId(terminal.id) },
        kindItem(kind, translate('terminal.tabs.newWith', { agent: kindLabel(kind) }), { access: false }),
        { separator: true },
        { id: 'close', label: translate('terminal.tabs.close'), icon: X, danger: true, run: () => handlers.close(terminal) },
      ];
      menuNode = <Menu anchor={menu.anchor} items={items} onClose={closeMenu} label={translate('terminal.tabs.actions')} style={accentStyle(session)} className="session-scope" />;
    }
  }

  const newLabel = translate('terminal.tabs.new');
  return (
    <div className="terminais-termtabs">
      <div
        ref={listRef}
        className="terminais-termtabs__list"
        role="tablist"
        aria-label={translate('terminal.tabs.label', { name: session.name })}
        aria-orientation="horizontal"
        onKeyDown={onKeyDown}
        onWheel={(event) => {
          // A roda vertical rola a fileira quando ela não cabe.
          const list = listRef.current;
          if (list && Math.abs(event.deltaY) > Math.abs(event.deltaX) && list.scrollWidth > list.clientWidth) list.scrollLeft += event.deltaY;
        }}
      >
        {terminals.map((terminal, index) => (
          <TerminalTab
            key={terminal.id}
            terminal={terminal}
            cwd={session.cwd}
            active={terminal.id === activeId}
            number={tabNumber(index, terminals.length)}
            panelId={panelId}
            renaming={renamingId === terminal.id}
            dragging={drag?.id === terminal.id}
            drop={drag?.target?.id === terminal.id ? (drag.target.after ? 'after' : 'before') : null}
            handlers={handlers}
          />
        ))}
      </div>
      <button
        ref={addRef}
        type="button"
        className={`terminais-termtabs__add${menu?.kind === 'plus' ? ' is-open' : ''}`}
        aria-label={newLabel}
        aria-haspopup="menu"
        aria-expanded={menu?.kind === 'plus'}
        title={translate('terminal.tabs.newShortcut', { shortcut: shortcutLabel('Mod+T') })}
        onClick={() => (menu?.kind === 'plus' ? closeMenu() : openPlus())}
      >
        <Plus size={16} strokeWidth={1.9} aria-hidden="true" />
      </button>
      {menuNode}
    </div>
  );
}

export default memo(TerminalTabs);
