// SPDX-License-Identifier: Apache-2.0
// Aviso de que o executável do túnel sumiu ou foi barrado. No Windows diz o que
// aconteceu e leva à Segurança do Windows; nos outros sistemas, manda repor o
// arquivo. O Cialai reconecta sozinho quando o arquivo volta.

import React, { useEffect, useRef } from 'react';
import { Download, ShieldAlert } from 'lucide-react';
import { useToast } from '../components/ui.jsx';
import { openExternal } from '../lib/downloads.js';
import { invoke, isTauri } from '../lib/native.js';
import { platform } from '../lib/platform.js';
import { useTunnel } from './TunnelContext.jsx';
import { translate } from './i18n.js';

export const DOWNLOAD_PAGE = 'https://cialai.com.br/#baixar';

const onWindows = () => platform().os === 'windows';

export default function TunnelObstacle({ obstacle }) {
  const notify = useToast();
  if (!obstacle) return null;
  const windows = onWindows();
  const failed = (error) => notify(translate('desktop.preferences.openError', { error: error?.message || error }), 'warning');
  const openSecurity = () => { if (isTauri()) invoke('open_windows_security').catch(failed); };
  const openDownload = () => { Promise.resolve(openExternal(DOWNLOAD_PAGE)).catch(failed); };
  return <div className="mac-obstacle" role="alert" data-obstacle={obstacle}>
    <p className="mac-obstacle__title"><ShieldAlert aria-hidden="true" /><span>{translate(windows ? 'desktop.obstacle.windowsTitle' : 'desktop.obstacle.title')}</span></p>
    <p>{translate(windows ? 'desktop.obstacle.windowsReason' : 'desktop.obstacle.reason')}</p>
    {windows ? <ol>
      <li>{translate('desktop.obstacle.stepOpen')}</li>
      <li>{translate('desktop.obstacle.stepRestore')}</li>
      <li>{translate('desktop.obstacle.stepWait')}</li>
    </ol> : null}
    <p className="mac-obstacle__note">{translate(windows ? 'desktop.obstacle.windowsNote' : 'desktop.obstacle.note')}</p>
    <div className="mac-obstacle__actions">
      {windows ? <button type="button" className="btn btn-primary btn-sm" onClick={openSecurity}><ShieldAlert aria-hidden="true" />{translate('desktop.obstacle.openSecurity')}</button> : null}
      <button type="button" className={`btn btn-sm ${windows ? 'btn-quiet' : 'btn-primary'}`} onClick={openDownload}><Download aria-hidden="true" />{translate('desktop.obstacle.download')}</button>
    </div>
  </div>;
}

// Aviso passageiro, um por bloqueio, mesmo com o diálogo fechado, e outro
// quando a conexão volta. O ponto da barra do topo segue vermelho até lá.
export function TunnelObstacleToast() {
  const notify = useToast();
  const { snapshot } = useTunnel();
  const shown = useRef(false);
  const obstacle = snapshot.obstacle || null;
  const connected = snapshot.startup === 'started';
  useEffect(() => {
    if (obstacle && !shown.current) {
      shown.current = true;
      notify(translate(onWindows() ? 'desktop.obstacle.windowsToast' : 'desktop.obstacle.toast'), 'warning');
    } else if (!obstacle && connected && shown.current) {
      shown.current = false;
      notify(translate('desktop.obstacle.resolved'), 'success');
    }
  }, [obstacle, connected, notify]);
  return null;
}
