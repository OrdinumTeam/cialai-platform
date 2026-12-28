// SPDX-License-Identifier: Apache-2.0
// Mudo dos avisos na barra do topo, ABA-24. E o interruptor Som das
// Preferencias, em Avisos, a um clique: os dois mostram sempre o mesmo valor.

import React, { useEffect, useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useToast } from '../components/ui.jsx';
import { alertSoundEnabled, readAlertPreferences, setAlertSoundEnabled, subscribeAlertPreferences } from '../terminals/alert-sound.js';
import { translate, useI18n } from './i18n.js';

export default function AlertMuteButton() {
  useI18n();
  const notify = useToast();
  const enabled = useSyncExternalStore(subscribeAlertPreferences, alertSoundEnabled, alertSoundEnabled);
  // Sem nenhum aviso ainda, ninguem leu as preferencias: o botao pede a
  // primeira leitura para nascer com o icone certo.
  useEffect(() => { Promise.resolve(readAlertPreferences()).catch(() => {}); }, []);

  const muted = enabled === false;
  const label = translate(muted ? 'desktop.alerts.unmute' : 'desktop.alerts.mute');
  const toggle = () => {
    setAlertSoundEnabled(muted).catch((error) => notify(translate('desktop.preferences.saveError', { error: error?.message || error }), 'warning'));
  };
  return <button type="button" className="mac-tool" data-alert-mute aria-pressed={muted} aria-label={label} title={label} disabled={enabled === null} onClick={toggle}>{muted ? <VolumeX size={15} strokeWidth={1.75} /> : <Volume2 size={15} strokeWidth={1.75} />}</button>;
}
