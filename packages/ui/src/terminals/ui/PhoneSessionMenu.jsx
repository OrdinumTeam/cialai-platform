// SPDX-License-Identifier: Apache-2.0
// Ações de terminal no celular. O card no modo toque desligava menu de
// contexto, arraste, duplo clique e o botão de três pontos, então nenhuma das
// ações do menu do computador existia no aparelho.
//
// Aqui elas voltam numa folha inferior, aberta pelo botão de três pontos do
// card ou por toque longo, e pelo mesmo menu no cabeçalho do terminal aberto.
// Fora ficam as que só fazem sentido no computador: abrir e parar o Dev
// Browser e abrir a pasta no gerenciador de arquivos.
import React, { useState } from 'react';
import {
  ArrowDown, ArrowUp, Check, ChevronLeft, Copy, FolderSearch, Palette, Pin, PinOff, Plus, Power, RotateCcw, SquarePlus, Tag, TextCursorInput, UserRound,
} from 'lucide-react';
import { Sheet } from './dialogs.jsx';
import { SESSION_COLORS, canMoveSession } from '../runtime.js';
import { SESSION_ICONS } from '../session-icons.js';
import { activeTerminal } from '../session-terminals.js';
import { sessionAccentStyle } from '../session-accent.js';
import { shortPath } from '../files.js';
import { translate } from '../../shared/i18n.js';

// As ações em quatro grupos, separados por divisores: identidade da sessão,
// posição na lista, o que se faz com a pasta e o agente, e por fim as que
// mexem no processo. `kind` é o que o chamador recebe; nenhuma ação é
// executada aqui dentro.
export function menuGroups(session) {
  if (!session) return [];
  // O processo e o do terminal ativo, o mesmo que a tela da sessao mostra.
  const terminal = activeTerminal(session);
  const running = terminal.status === 'running';
  return [
    { id: 'identity', items: [
      { kind: 'rename', label: translate('terminal.menu.renameSession'), icon: TextCursorInput },
      { kind: 'subtitle', label: translate(session.subtitle ? 'terminal.menu.editSubtitle' : 'terminal.menu.setSubtitle'), icon: Tag },
      { kind: 'color', label: translate('terminal.menu.sessionAppearance'), icon: Palette },
    ] },
    { id: 'order', items: [
      { kind: 'pin', label: translate(session.pinned ? 'terminal.menu.unpin' : 'terminal.menu.pin'), icon: session.pinned ? PinOff : Pin },
      { kind: 'up', label: translate('terminal.menu.moveUp'), icon: ArrowUp, disabled: !canMoveSession(session.id, -1) },
      { kind: 'down', label: translate('terminal.menu.moveDown'), icon: ArrowDown, disabled: !canMoveSession(session.id, 1) },
    ] },
    { id: 'folder', items: [
      // Caminho discreto para a segunda aba: com uma aba só, a tela da sessão
      // não mostra a fileira de pílulas. Sessão de Broto tem um terminal só.
      ...(session.deviceId ? [] : [{ kind: 'tab', label: translate('terminal.phone.newTab'), icon: SquarePlus }]),
      { kind: 'clone', label: translate('terminal.menu.newSessionDirectory'), icon: Plus },
      // Um terminal ja aberto nao muda de ambiente: abrir o agente com as
      // variaveis na linha e a unica forma de trocar de conta nele.
      {
        kind: 'launch',
        label: translate('terminal.profiles.launchHere'),
        icon: UserRound,
        disabled: !running || Boolean(terminal.activity?.foreground),
        hint: terminal.activity?.foreground ? translate('terminal.profiles.launchBusy') : undefined,
      },
      { kind: 'directory', label: translate('terminal.menu.changeFolder'), icon: FolderSearch, disabled: !running },
      { kind: 'copy', label: translate('terminal.explorer.copyPath'), icon: Copy },
    ] },
    // Reiniciar e encerrar matam o processo; os dois pedem confirmação.
    { id: 'process', items: [
      { kind: 'restart', label: translate('terminal.menu.restartTerminal'), icon: RotateCcw },
      { kind: 'close', label: translate('terminal.menu.closeSession'), icon: Power, danger: true },
    ] },
  ];
}

// As mesmas ações numa lista só, na ordem do menu do computador.
export function menuItems(session) {
  return menuGroups(session).flatMap((group) => group.items);
}

export default function PhoneSessionMenu({ session, open, onClose, onAction }) {
  const [colors, setColors] = useState(false);
  if (!session) return null;
  const close = () => { setColors(false); onClose(); };
  const run = (kind) => {
    if (kind === 'color') { setColors(true); return; }
    close();
    onAction(kind, session);
  };
  const pick = (color) => { close(); onAction('color', session, color); };
  const pickIcon = (icon) => { close(); onAction('icon', session, icon); };
  const current = SESSION_COLORS.find((color) => color.id === session.color) || null;
  return (
    <Sheet
      open={open}
      title={session.name}
      onClose={close}
      actions={<button type="button" className="btn btn-ghost" onClick={close}>{translate('terminal.common.cancel')}</button>}
    >
      {/* A folha abre fora do card, então leva o tom da própria sessão: a cor e o
          ícone marcados no seletor ficam na cor dela, não no rosa da lista. */}
      <div className="phone-menu__scope session-scope" style={sessionAccentStyle(session)}>
      {session.cwd ? <p className="phone-menu__path">{shortPath(session.cwd)}</p> : null}
      {colors ? (
        <div className="phone-menu phone-menu--colors">
          <button type="button" className="phone-menu__item phone-menu__back" onClick={() => setColors(false)}>
            <ChevronLeft size={18} strokeWidth={1.75} aria-hidden="true" />
            {translate('terminal.phone.menuBack')}
          </button>
          <div className="phone-menu__swatches" role="menu" aria-label={translate('terminal.menu.sessionColor')}>
            <button type="button" role="menuitemradio" aria-checked={!session.color} className="phone-menu__color" aria-label={translate('terminal.menu.noColor')} onClick={() => pick(null)}>
              <span className="phone-menu__swatch phone-menu__swatch--none" aria-hidden="true">{!session.color ? <Check size={16} strokeWidth={2.4} /> : null}</span>
              <span className="phone-menu__color-name">{translate('terminal.menu.noColor')}</span>
            </button>
            {SESSION_COLORS.map((color) => (
              <button
                type="button"
                key={color.id}
                role="menuitemradio"
                aria-checked={session.color === color.id}
                className="phone-menu__color"
                aria-label={translate(`terminal.color.${color.id}`)}
                onClick={() => pick(color.id)}
              >
                <span className="phone-menu__swatch" style={{ '--swatch-light': color.light, '--swatch-dark': color.dark }} aria-hidden="true">{session.color === color.id ? <Check size={16} strokeWidth={2.4} /> : null}</span>
                <span className="phone-menu__color-name">{translate(`terminal.color.${color.id}`)}</span>
              </button>
            ))}
          </div>
          <p className="phone-menu__heading">{translate('terminal.menu.iconSection')}</p>
          <div className="phone-menu__icons" role="menu" aria-label={translate('terminal.newSession.icon')}>
            <button type="button" role="menuitemradio" aria-checked={!session.icon} className={`phone-menu__icon is-default${!session.icon ? ' is-current' : ''}`} aria-label={translate('terminal.menu.defaultIcon')} onClick={() => pickIcon(null)}>{translate('terminal.icon.default')}</button>
            {SESSION_ICONS.map((entry) => {
              const { Icon } = entry;
              return (
                <button type="button" key={entry.id} role="menuitemradio" aria-checked={session.icon === entry.id} className={`phone-menu__icon${session.icon === entry.id ? ' is-current' : ''}`} aria-label={translate(entry.labelKey)} onClick={() => pickIcon(entry.id)}>
                  <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="phone-menu" role="menu" aria-label={translate('terminal.session.actionsFor', { name: session.name })}>
          {menuGroups(session).map((group, index) => (
            <div key={group.id} className="phone-menu__group" role="group">
              {index > 0 ? <hr className="phone-menu__divider" aria-hidden="true" /> : null}
              {group.items.map((item) => (
                <button
                  type="button"
                  key={item.kind}
                  className={`phone-menu__item${item.danger ? ' is-danger' : ''}`}
                  role="menuitem"
                  disabled={item.disabled}
                  title={item.hint}
                  onClick={() => run(item.kind)}
                >
                  <item.icon size={18} strokeWidth={1.75} aria-hidden="true" />
                  <span className="phone-menu__label">{item.label}</span>
                  {item.kind === 'color' && current ? <span className="phone-menu__swatch phone-menu__swatch--small" style={{ '--swatch-light': current.light, '--swatch-dark': current.dark }} aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      </div>
    </Sheet>
  );
}
