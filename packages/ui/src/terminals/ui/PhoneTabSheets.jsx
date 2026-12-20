// SPDX-License-Identifier: Apache-2.0
// Folhas das abas na página do celular: a de abrir uma aba nova na mesma
// pasta, a das ações de uma aba, que o toque longo na pílula abre, e a de
// preferências da página, com o som de aviso.
//
// Nenhum comando novo: abrir usa `pty_spawn`, renomear `pty_presentation` e
// fechar `pty_kill`, pelos níveis de biometria que já valem para a sessão.

import React, { useEffect, useState } from 'react';
import { Pencil, RotateCcw, SquareTerminal, X } from 'lucide-react';
import { hasBridge, invoke } from '../../lib/native.js';
import { isDemo, openTerminal, reopenClosedTerminal } from '../runtime.js';
import { setLayout, useLayout } from '../layout.js';
import { sessionAccentStyle } from '../session-accent.js';
import { shortPath } from '../files.js';
import { Sheet } from './dialogs.jsx';
import { AGENTS, groupProfiles } from './AgentProfiles.jsx';
import { TerminalGlyph, terminalLook } from './TerminalChips.jsx';
import { translate } from '../../shared/i18n.js';

const SHELL = 'shell';

// A conta que a aba nova usa: a ativa do computador para aquele agente ou a
// primeira, como o fluxo de sessão nova marca de início.
export function tabAccount(profiles, agent) {
  const list = groupProfiles(Array.isArray(profiles) ? profiles : []).find((group) => group.id === agent)?.profiles || [];
  return list.find((profile) => profile.active) || list[0] || null;
}

// Abre a aba. Devolve a tag ou null quando o runtime recusou.
export function openTab(session, agent, profiles) {
  if (agent === SHELL) return openTerminal(session.id);
  if (isDemo()) return openTerminal(session.id, { agent });
  const account = tabAccount(profiles, agent);
  if (!account) return null;
  return openTerminal(session.id, { agent, profile: account.id });
}

export function PhoneNewTabSheet({ session, onClose }) {
  const [profiles, setProfiles] = useState(null);
  const sessionId = session?.id || null;
  useEffect(() => {
    if (!sessionId) return;
    if (!hasBridge() || isDemo()) { setProfiles([]); return; }
    let alive = true;
    setProfiles(null);
    invoke('agent_profiles').then((list) => { if (alive) setProfiles(Array.isArray(list) ? list : []); }).catch(() => { if (alive) setProfiles([]); });
    return () => { alive = false; };
  }, [sessionId]);
  const closed = session?.closedTerminals?.length || 0;
  const pick = (agent) => {
    const target = session;
    onClose();
    if (target) openTab(target, agent, profiles);
  };
  return (
    <Sheet
      open={Boolean(session)}
      title={translate('terminal.phone.newTabIn', { name: session?.name || '' })}
      onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" onClick={onClose}>{translate('terminal.common.cancel')}</button>}
    >
      {session ? <div className="phone-menu__scope session-scope" style={sessionAccentStyle(session)}>
        <p className="phone-menu__path">{translate('terminal.phone.newTabDetail')}</p>
        <div className="phone-agent-grid phone-tab-agents" role="group" aria-label={translate('terminal.newSession.agent')}>
          {[...AGENTS, SHELL].map((id) => {
            const missing = id !== SHELL && !isDemo() && profiles !== null && !tabAccount(profiles, id);
            const loading = id !== SHELL && !isDemo() && profiles === null;
            const account = id !== SHELL && profiles ? tabAccount(profiles, id) : null;
            const detail = id === SHELL ? translate('terminal.newSession.shellDetail')
              : loading ? translate('terminal.profiles.loading')
                : missing ? translate('terminal.newSession.noAgent')
                  : account?.label || '';
            return (
              <button type="button" key={id} className={`phone-agent phone-agent--${id}`} disabled={missing || loading} onClick={() => pick(id)}>
                <span className="phone-agent__icon" aria-hidden="true">{id === SHELL ? <SquareTerminal size={22} /> : <TerminalGlyph kind={id} size={22} />}</span>
                <strong>{id === SHELL ? translate('terminal.newSession.shell') : translate(`terminal.profiles.agent.${id}`)}</strong>
                {detail ? <span>{detail}</span> : null}
              </button>
            );
          })}
        </div>
        {closed ? <div className="phone-menu">
          <button type="button" className="phone-menu__item" onClick={() => { const target = session; onClose(); reopenClosedTerminal(target.id); }}>
            <RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />
            <span className="phone-menu__label">{translate('terminal.phone.reopenTab')}</span>
          </button>
        </div> : null}
      </div> : null}
    </Sheet>
  );
}

// Ações da aba, pelo toque longo na pílula: renomear e fechar.
export function PhoneTabActionsSheet({ session, terminal, onClose, onRename, onCloseTab }) {
  const look = session && terminal ? terminalLook(terminal, session.cwd) : null;
  return (
    <Sheet
      open={Boolean(look)}
      title={look?.title || ''}
      onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" onClick={onClose}>{translate('terminal.common.cancel')}</button>}
    >
      {look ? <div className="phone-menu__scope session-scope" style={sessionAccentStyle(session)}>
        <p className="phone-menu__path">{shortPath(session.cwd)}</p>
        <div className="phone-menu" role="menu" aria-label={look.title}>
          <button type="button" role="menuitem" className="phone-menu__item" onClick={() => onRename(terminal)}>
            <Pencil size={18} strokeWidth={1.75} aria-hidden="true" />
            <span className="phone-menu__label">{translate('terminal.phone.renameTab')}</span>
          </button>
          <hr className="phone-menu__divider" aria-hidden="true" />
          <button type="button" role="menuitem" className="phone-menu__item is-danger" onClick={() => onCloseTab(terminal)}>
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
            <span className="phone-menu__label">{translate('terminal.phone.closeTab')}</span>
          </button>
        </div>
      </div> : null}
    </Sheet>
  );
}

// Preferências da página do celular. O som de aviso é por aparelho e nasce
// desligado: no Android o som da página sai no volume de mídia.
export function PhoneSettingsSheet({ open, onClose }) {
  const layout = useLayout();
  return (
    <Sheet
      open={open}
      title={translate('terminal.phone.settings')}
      onClose={onClose}
      actions={<button type="button" className="btn btn-ghost" onClick={onClose}>{translate('terminal.phone.composer.close')}</button>}
    >
      <div className="phone-settings">
        <label className="phone-keys__switch">
          <span className="phone-keys__switch-text">
            <span>{translate('terminal.phone.alertSound')}</span>
            <small>{translate('terminal.phone.alertSoundDescription')}</small>
          </span>
          <input type="checkbox" role="switch" checked={layout.alertSound === true} onChange={(event) => setLayout({ alertSound: event.target.checked })} />
          <span className="phone-keys__switch-track" aria-hidden="true" />
        </label>
      </div>
    </Sheet>
  );
}
