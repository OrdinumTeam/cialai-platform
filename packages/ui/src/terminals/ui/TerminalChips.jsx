// SPDX-License-Identifier: Apache-2.0
// Chips de terminal no card de uma sessão com várias abas, no computador e no
// celular: um botão por terminal, com o ícone do agente e uma bolinha de
// estado, até cinco, e o resto num contador. O toque no chip abre aquele
// terminal.
//
// Cada chip assina só o evento `terminal` da própria tag e só redesenha
// quando o texto do que mostra muda: a saída de uma aba não redesenha os
// outros chips nem o card vizinho. As pílulas da tela da sessão no celular
// usam a mesma leitura, por `terminalLook` e `useWatched`.
//
// O título nunca decide estado, cor nem ícone. O estado vem da ordem de
// urgência e o ícone, do agente medido.

import React, { memo, useEffect, useMemo, useReducer, useRef } from 'react';
import { SquareTerminal } from 'lucide-react';
import claudeGlyph from '../../notch/glyphs/claude.svg?raw';
import openaiGlyph from '../../notch/glyphs/openai.svg?raw';
import { describe, subscribe } from '../runtime.js';
import { sessionTerminals } from '../session-terminals.js';
import { tabAgentKind, tabState, tabTitle } from '../terminal-tabs.js';
import { cardEvents, terminalEvents, watchShown } from '../card-watch.js';
import { getLocale, translate, useI18n } from '../../shared/i18n.js';

// Quantos chips o card mostra antes do contador.
export const CHIP_LIMIT = 5;
// Sem o `<title>` do arquivo: o nome vai no botão, e o título do SVG viraria
// uma segunda dica por cima da dele.
const untitled = (svg) => String(svg).replace(/<title>[\s\S]*?<\/title>/, '');
const GLYPHS = Object.freeze({ claude: untitled(claudeGlyph), codex: untitled(openaiGlyph) });

export const agentLabel = (kind) => translate(`terminal.profiles.agent.${kind}`);

// Ícone de um terminal: o glifo do agente que roda nele ou o de terminal.
export function TerminalGlyph({ kind, size = 13, className = '' }) {
  const classes = `terminal-glyph terminal-glyph--${GLYPHS[kind] ? kind : 'shell'}${className ? ` ${className}` : ''}`;
  if (GLYPHS[kind]) {
    return <span className={classes} style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: GLYPHS[kind] }} />;
  }
  return <span className={classes} style={{ width: size, height: size }} aria-hidden="true"><SquareTerminal size={size} strokeWidth={1.9} /></span>;
}

// O que um chip ou uma pílula mostram de um terminal, e a chave que diz quando
// redesenhar: ícone, estado, título e o nome acessível.
export function terminalLook(terminal, cwd = '') {
  const kind = tabAgentKind(terminal);
  const mark = attentionMark(terminal, tabState(terminal));
  const title = tabTitle(terminal, { cwd, agentLabel });
  const status = describe(terminal);
  const attention = terminal.attention && terminal.attention.kind !== 'exited' && terminal.attention.kind !== 'error' ? terminal.attention.message : '';
  const label = [title, status?.label, attention].filter(Boolean).join(', ');
  return { kind, ...mark, title, label, key: `${kind || ''}|${mark.state}|${mark.tone}|${mark.pulse ? 1 : 0}|${title}|${label}` };
}

// O sino e o aviso por OSC pedem olhar: mostram a exclamação de quem pede
// ação, e não o check da resposta nova. Só a marca muda; o estado e a ordem
// de urgência seguem os da função pura.
const CALLING = new Set(['bell', 'notify']);
export function attentionMark(terminal, mark) {
  if (mark.state !== 'fresh' || !CALLING.has(terminal?.attention?.kind)) return mark;
  return { ...mark, mark: 'exclaim' };
}

// Desenho de cada marca parada, num quadro de 12 por 12, em traço da cor da
// sessão. O ponto da exclamação é um traço de comprimento zero com ponta
// redonda.
const MARK_PATHS = Object.freeze({
  exclaim: Object.freeze(['M6 2.4v4.7', 'M6 10.2v.01']),
  check: Object.freeze(['M2.6 6.5l2.3 2.3 4.5-5.2']),
  cross: Object.freeze(['M3 3l6 6', 'M9 3l-6 6']),
});

// Marca de estado de um terminal, a mesma no chip, na aba e na pílula: o arco
// que corre pela borda de quem o contém, ou o desenho parado. `className` põe
// a marca no lugar de cada um.
export function TerminalStateMark({ look, className = '' }) {
  if (look?.mark === 'arc') return <span className="terminal-arc" aria-hidden="true" />;
  const paths = MARK_PATHS[look?.mark];
  if (!paths) return null;
  return (
    <span className={`terminal-mark terminal-mark--${look.mark}${className ? ` ${className}` : ''}`} aria-hidden="true">
      <svg viewBox="0 0 12 12" focusable="false">{paths.map((d) => <path key={d} d={d} />)}</svg>
    </span>
  );
}

// Redesenha quando um evento que `matches` aceita chega e, nos que pedem
// comparação, só quando `currentKey()` difere da chave desenhada.
export function useWatched(matches, renderedKey, currentKey) {
  const [, redraw] = useReducer((count) => count + 1, 0);
  const rendered = useRef(renderedKey);
  rendered.current = renderedKey;
  const current = useRef(currentKey);
  current.current = currentKey;
  useEffect(() => watchShown({
    subscribe,
    matches,
    shown: () => current.current(),
    rendered: () => rendered.current,
    redraw,
  }), [matches]);
}

// Assinatura do card: com um terminal, todo evento da sessão redesenha, como
// sempre; com vários, o `activity` só redesenha quando `shownKey()` mudou.
export function useCardWatch(session, shownKey) {
  const matches = useMemo(() => cardEvents(session.id, () => sessionTerminals(session).length > 1), [session]);
  const key = sessionTerminals(session).length > 1 ? shownKey() : '';
  useWatched(matches, key, shownKey);
}


// `lookKey` é a chave do que o chip mostra, lida pela fileira quando o card
// redesenha: com o memo, só redesenha o chip cuja aparência mudou, mesmo
// quando a mudança chegou sem o evento `terminal` dele.
export const TerminalChip = memo(function TerminalChip({ terminal, cwd, active = false, variant = 'card', onOpen }) {
  useI18n();
  const matches = useMemo(() => terminalEvents(terminal.id), [terminal.id]);
  const look = terminalLook(terminal, cwd);
  useWatched(matches, look.key, () => terminalLook(terminal, cwd).key);
  const classes = ['terminal-chip', `terminal-chip--${variant}`, `terminal-chip--${look.state}`];
  if (active) classes.push('is-active');
  return (
    <button
      type="button"
      className={classes.join(' ')}
      data-terminal-id={terminal.id}
      aria-label={look.label}
      aria-current={active ? 'true' : undefined}
      title={look.label}
      onClick={(event) => { event.stopPropagation(); onOpen(terminal.id); }}
    >
      <TerminalGlyph kind={look.kind} size={variant === 'phone' ? 15 : 13} />
      <TerminalStateMark look={look} className="terminal-chip__badge" />
    </button>
  );
});

// A fileira de chips de uma sessão. `showActive` marca a aba ativa, o que o
// computador faz no card escolhido. Sem memo: a lista de abas muda dentro do
// mesmo objeto de sessão, e quem redesenha a fileira é o card.
export default function TerminalChips({ session, variant = 'card', showActive = false, onOpen }) {
  const terminals = sessionTerminals(session);
  const shown = terminals.slice(0, CHIP_LIMIT);
  const hidden = terminals.length - shown.length;
  const more = hidden > 0 ? translate(hidden === 1 ? 'terminal.chips.moreLabelOne' : 'terminal.chips.moreLabelMany', { count: hidden.toLocaleString(getLocale()) }) : '';
  return (
    <div className={`terminal-chips terminal-chips--${variant}`} role="group" aria-label={translate('terminal.chips.label', { name: session.name })}>
      {shown.map((terminal) => (
        <TerminalChip key={terminal.id} terminal={terminal} cwd={session.cwd} lookKey={terminalLook(terminal, session.cwd).key} active={showActive && terminal.id === session.activeTerminalId} variant={variant} onOpen={onOpen} />
      ))}
      {hidden > 0 ? (
        <span className="terminal-chips__more" title={more}>
          <span aria-hidden="true">{translate('terminal.chips.more', { count: hidden.toLocaleString(getLocale()) })}</span>
          <span className="sr-only">{more}</span>
        </span>
      ) : null}
    </div>
  );
}
