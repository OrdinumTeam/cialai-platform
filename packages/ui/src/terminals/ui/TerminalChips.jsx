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

// O sino e o aviso por OSC pedem olhar, como no card de sempre: laranja
// pulsando, e não o verde da resposta nova. Só a cor muda; o estado e a ordem
// de urgência seguem os da função pura.
const CALLING = new Set(['bell', 'notify']);
export function attentionMark(terminal, mark) {
  if (mark.state !== 'fresh' || !CALLING.has(terminal?.attention?.kind)) return mark;
  return { ...mark, tone: 'warn', mark: 'dot', pulse: true };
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

// Bolinha de estado do chip: parada, pulsando na aprovação e respirando no
// trabalho. Ocioso não mostra nada.
function StateBadge({ look }) {
  if (!look.mark) return null;
  const classes = ['terminal-chip__badge', `terminal-chip__badge--${look.tone}`];
  if (look.pulse) classes.push('is-pulse');
  if (look.mark === 'bars') classes.push('is-breath');
  return <span className={classes.join(' ')} aria-hidden="true" />;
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
      <StateBadge look={look} />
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
