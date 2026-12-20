// SPDX-License-Identifier: Apache-2.0
// Abas da sessão aberta no celular, em pílulas acima do terminal, e o botão
// mais que abre outra aba na mesma pasta. O toque ativa a aba; segurar 480 ms
// abre renomear e fechar. A fileira rola para os lados quando não cabe, e a
// aba ativa fica sempre à vista.
//
// Cada pílula assina só o evento `terminal` da própria tag, como o chip do
// card: a saída de uma aba não redesenha as outras.

import React, { memo, useEffect, useMemo, useRef } from 'react';
import { Plus } from 'lucide-react';
import { activeTerminal, sessionTerminals } from '../session-terminals.js';
import { createTabHold, swallowReleaseClick } from '../phone-tabs.js';
import { terminalEvents } from '../card-watch.js';
import { TerminalGlyph, terminalLook, useWatched } from './TerminalChips.jsx';
import { translate, useI18n } from '../../shared/i18n.js';

// Marca de estado da pílula: as barras no trabalho, a bolinha nos outros
// estados e nada no ocioso.
function StateMark({ look }) {
  if (look.mark === 'bars') return <span className="terminais-activity phone-tab__bars" aria-hidden="true"><i /><i /><i /></span>;
  if (look.mark !== 'dot') return null;
  return <span className={`phone-tab__dot phone-tab__dot--${look.tone}${look.pulse ? ' is-pulse' : ''}`} aria-hidden="true" />;
}

const PhoneTab = memo(function PhoneTab({ terminal, cwd, active, gesture, onActivate }) {
  useI18n();
  const matches = useMemo(() => terminalEvents(terminal.id), [terminal.id]);
  const look = terminalLook(terminal, cwd);
  useWatched(matches, look.key, () => terminalLook(terminal, cwd).key);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      aria-label={look.label}
      className={`phone-tab phone-tab--${look.state}${active ? ' is-active' : ''}`}
      data-terminal-id={terminal.id}
      onPointerDown={(event) => gesture.pointerDown(terminal.id, event.clientX, event.clientY)}
      onPointerMove={(event) => gesture.pointerMove(event.clientX, event.clientY)}
      onPointerUp={gesture.pointerUp}
      onPointerCancel={gesture.pointerCancel}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => { if (gesture.click(terminal.id)) onActivate(terminal.id); }}
    >
      <TerminalGlyph kind={look.kind} size={15} />
      <span className="phone-tab__title">{look.title}</span>
      <StateMark look={look} />
    </button>
  );
});

export default function PhoneTabs({ session, onActivate, onAdd, onActions }) {
  useI18n();
  const terminals = sessionTerminals(session);
  const activeId = activeTerminal(session)?.id || null;
  const row = useRef(null);
  // O toque longo chama a versão mais nova de `onActions`, sem refazer o gesto.
  const actions = useRef(onActions);
  actions.current = onActions;
  const gesture = useMemo(() => createTabHold({
    hold: (id) => {
      const terminal = sessionTerminals(session).find((entry) => entry.id === id);
      if (!terminal) return;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(12);
      swallowReleaseClick();
      actions.current(terminal);
    },
  }), [session]);
  useEffect(() => gesture.dispose, [gesture]);
  // A aba ativa entra na vista quando muda, sem rolar a página.
  useEffect(() => {
    const element = row.current?.querySelector('.phone-tab.is-active');
    element?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [activeId, terminals.length]);
  return (
    <div className="phone-tabs" ref={row}>
      <div className="phone-tabs__list" role="tablist" aria-label={translate('terminal.phone.tabs', { name: session.name })}>
        {terminals.map((terminal) => (
          <PhoneTab key={terminal.id} terminal={terminal} cwd={session.cwd} lookKey={terminalLook(terminal, session.cwd).key} active={terminal.id === activeId} gesture={gesture} onActivate={onActivate} />
        ))}
      </div>
      {session.deviceId ? null : (
        <button type="button" className="phone-tabs__add" aria-label={translate('terminal.phone.newTab')} title={translate('terminal.phone.newTab')} onClick={onAdd}>
          <Plus size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
