// SPDX-License-Identifier: Apache-2.0
// Rotating, one-use pairing QR with optional four-digit approval.
// O QR aparece assim que `pair.begin` responde e já leva o endereço onion; a
// linha da reserva mostra quando o celular de outra rede consegue chegar.
//
// A janela de pareamento é uma só: dura PAIR_TTL_SECONDS a partir do primeiro
// código e o QR troca dentro dela a cada rotação. Cada código novo nasce com
// o prazo que sobra da janela, então a validade restante só diminui; no fim
// o diálogo avisa que expirou e oferece uma janela nova.
//
// Quando a rede não vai subir, o lugar do QR mostra o motivo real, a pasta do
// `app.log` e o caminho para o diagnóstico avançado, em vez de ficar em
// "Preparando a conexão…" para sempre.
//
// O QR tem dois formatos, pela decisão 083: o texto `CIALAI2.` puro, que todo
// app publicado lê, e o link https://cialai.com.br/p#, que a câmera do
// celular entrega ao app. O diálogo abre em PAIR_QR_DEFAULT e oferece o outro;
// a escolha vale só enquanto ele está aberto. O payload só existe no desenho
// do QR: nunca em texto, atributo, link clicável ou log.

import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Activity, Camera, Check, Info, QrCode, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { AppModal } from '../components/ui.jsx';
import { invoke, isTauri } from '../lib/native.js';
import { useTunnel, tunnelErrorMessage } from './TunnelContext.jsx';
import { DirectValue, ReserveValue } from './AccessPanel.jsx';
import { PAIR_LINK_APP_VERSION, PAIR_QR_DEFAULT, PAIR_QR_SIZE, PAIR_ROTATION_SECONDS, PAIR_TTL_SECONDS, directReady, expiryMillis, formatPairTime, networkFailed, networkFailureReason, pairClock, pairQrText, reserveStatus } from './tunnel-model.js';
import { translate } from './i18n.js';

const rotationOf = (pair) => Math.max(1, Number(pair?.rotateAfterSeconds) || PAIR_ROTATION_SECONDS);
// Com um pedido de aprovação na tela, o giro espera: trocar o código chamaria
// `pair.cancel` e tiraria da frente o pedido que a pessoa está conferindo. O
// sidecar segura o pedido por no máximo 60 s, então a espera tem fim.
const APPROVAL_HOLD_POLL_MS = 1000;

// Segundos que sobram da janela; zero quando ela acabou ou nunca começou.
export function windowRemaining(deadlineMs, now = Date.now()) {
  if (!Number.isFinite(deadlineMs)) return 0;
  return Math.max(0, Math.ceil((deadlineMs - now) / 1000));
}

// Prazo do próximo código: o que sobra da janela, limitado ao TTL do sidecar.
export function nextTtl(deadlineMs, now = Date.now()) {
  const remaining = windowRemaining(deadlineMs, now);
  return remaining > 0 ? Math.min(PAIR_TTL_SECONDS, remaining) : 0;
}

// Pasta de registros do app, onde fica o `app.log`; vazia fora do desktop.
export function useLogDirectory(wanted) {
  const [directory, setDirectory] = useState('');
  useEffect(() => {
    if (!wanted || !isTauri()) return undefined;
    let active = true;
    invoke('app_paths').then((paths) => { if (active && typeof paths?.logs === 'string') setDirectory(paths.logs); }).catch(() => {});
    return () => { active = false; };
  }, [wanted]);
  return directory;
}

export default function PairingDialog({ open, onClose, onDevices, onDiagnostics }) {
  const tunnel = useTunnel();
  const canvasRef = useRef(null);
  const activePairRef = useRef(null);
  const rotationTimerRef = useRef(null);
  const approvalPendingRef = useRef(false);
  const deadlineRef = useRef(0);
  const [pair, setPair] = useState(null);
  const [startedAt, setStartedAt] = useState(0);
  const [clock, setClock] = useState({ rotationSeconds: PAIR_ROTATION_SECONDS, expirySeconds: 0 });
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');
  const [qrMode, setQrMode] = useState(PAIR_QR_DEFAULT);
  const ready = directReady(tunnel.snapshot);
  const networkDown = networkFailed(tunnel.snapshot);
  const reason = networkDown ? networkFailureReason(tunnel.snapshot, tunnel.lastError) : '';
  const logDirectory = useLogDirectory(open && networkDown);
  const qrSize = PAIR_QR_SIZE[qrMode];
  // Recalculado a cada código, então o link acompanha o giro de 90 s.
  const qrText = pairQrText(pair?.payload, qrMode);

  // A escolha do formato não vira preferência: o diálogo fechado volta ao padrão.
  useEffect(() => { if (!open) setQrMode(PAIR_QR_DEFAULT); }, [open]);

  // Diagnóstico avançado em Dispositivos, pelo mesmo evento que as
  // Preferências usam; o diálogo fecha antes para não cobrir a tela.
  const openDiagnostics = () => {
    onClose();
    if (onDiagnostics) onDiagnostics();
    else window.dispatchEvent(new CustomEvent('cialai:network-diagnostics'));
  };

  useEffect(() => {
    if (!qrText || !canvasRef.current) return;
    QRCode.toCanvas(canvasRef.current, qrText, {
      width: qrSize,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#241321', light: '#ffffff' },
    }).catch((renderError) => { setError(tunnelErrorMessage(renderError)); setState('error'); });
  }, [qrText, qrSize]);

  useEffect(() => {
    if (!open || !pair || !startedAt) return undefined;
    const update = () => {
      const now = Date.now();
      const next = pairClock(startedAt, deadlineRef.current, now, rotationOf(pair));
      setClock(next);
      if (next.expirySeconds <= 0) setState((current) => (current === 'ready' ? 'expired' : current));
    };
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [open, pair, startedAt]);

  const show = (next, freshWindow) => {
    activePairRef.current = next;
    const now = Date.now();
    // A janela começa no primeiro código e só recomeça por pedido da pessoa.
    if (freshWindow || !deadlineRef.current) deadlineRef.current = expiryMillis(next.expiresAt) || now + PAIR_TTL_SECONDS * 1000;
    setPair(next); setStartedAt(now); setClock(pairClock(now, deadlineRef.current, now, rotationOf(next))); setState('ready');
  };

  // Só pede o QR quando o ouvinte direto existe; antes disso `pair.begin`
  // responde `net_not_ready` e o diálogo espera o evento `net.state`.
  useEffect(() => {
    if (!open || !ready) return undefined;
    let active = true;
    deadlineRef.current = 0;
    const rotate = async (freshWindow) => {
      clearTimeout(rotationTimerRef.current);
      if (!freshWindow && approvalPendingRef.current) { rotationTimerRef.current = setTimeout(() => rotate(false), APPROVAL_HOLD_POLL_MS); return; }
      const ttl = freshWindow ? PAIR_TTL_SECONDS : nextTtl(deadlineRef.current);
      if (!ttl) { setState('expired'); return; }
      setState('loading'); setError('');
      const previous = activePairRef.current;
      if (previous) {
        try { await tunnel.cancelPair(previous.pairId); } catch (_error) { /* the prior key may already be consumed */ }
      }
      try {
        const next = await tunnel.beginPair({ ttlSeconds: ttl });
        if (!active) { await tunnel.cancelPair(next.pairId); return; }
        show(next, freshWindow);
        const wait = Math.min(rotationOf(next), windowRemaining(deadlineRef.current));
        if (wait > 0) rotationTimerRef.current = setTimeout(() => rotate(false), wait * 1000);
      } catch (pairError) {
        if (active) { setError(tunnelErrorMessage(pairError)); setState('error'); }
      }
    };
    rotate(true);
    return () => {
      active = false;
      clearTimeout(rotationTimerRef.current);
      const current = activePairRef.current;
      activePairRef.current = null;
      deadlineRef.current = 0;
      if (current) tunnel.cancelPair(current.pairId).catch(() => {});
      tunnel.clearPairEvent();
      setPair(null); setState('idle'); setError('');
    };
  }, [open, ready, tunnel.beginPair, tunnel.cancelPair, tunnel.clearPairEvent]);

  const event = tunnel.pairEvent;
  const matchingEvent = event?.data?.pairId && event.data.pairId === pair?.pairId ? event : null;
  const approval = matchingEvent?.event === 'pair.requested' ? matchingEvent.data : null;
  const completed = matchingEvent?.event === 'pair.completed' ? matchingEvent.data?.device : null;
  const failed = matchingEvent?.event === 'pair.failed' ? matchingEvent.data : null;
  const approvalPending = Boolean(approval);
  useEffect(() => { approvalPendingRef.current = approvalPending; }, [approvalPending]);

  // Pedido da pessoa: janela nova de PAIR_TTL_SECONDS, com rotação própria.
  const retry = async () => {
    const previous = activePairRef.current;
    setState('loading'); setError('');
    clearTimeout(rotationTimerRef.current);
    try {
      if (previous) await tunnel.cancelPair(previous.pairId);
      const next = await tunnel.beginPair({ ttlSeconds: PAIR_TTL_SECONDS });
      show(next, true);
      const schedule = async () => {
        if (approvalPendingRef.current) { rotationTimerRef.current = setTimeout(schedule, APPROVAL_HOLD_POLL_MS); return; }
        const ttl = nextTtl(deadlineRef.current);
        if (!ttl) { setState('expired'); return; }
        const current = activePairRef.current;
        setState('loading'); setError('');
        try {
          if (current) await tunnel.cancelPair(current.pairId);
          const rotated = await tunnel.beginPair({ ttlSeconds: ttl });
          show(rotated, false);
          const wait = Math.min(rotationOf(rotated), windowRemaining(deadlineRef.current));
          if (wait > 0) rotationTimerRef.current = setTimeout(schedule, wait * 1000);
        } catch (pairError) { setError(tunnelErrorMessage(pairError)); setState('error'); }
      };
      rotationTimerRef.current = setTimeout(schedule, Math.min(rotationOf(next), windowRemaining(deadlineRef.current)) * 1000);
    } catch (pairError) { setError(tunnelErrorMessage(pairError)); setState('error'); }
  };

  const decide = async (approved) => {
    setState('loading'); setError('');
    try { await tunnel.decidePair(pair.pairId, approved); setState('ready'); }
    catch (decisionError) { setError(tunnelErrorMessage(decisionError)); setState('error'); }
  };

  const tor = tunnel.snapshot.tor || tunnel.snapshot.net?.tor || pair?.reserve || null;
  const reserveReady = reserveStatus(tor).state === 'ready';
  const expired = state === 'expired';
  // Sem QR válido: a janela acabou ou a rede não vai subir.
  const blocked = expired || networkDown;
  const placeholder = networkDown ? translate('desktop.pair.networkFailed') : expired ? translate('desktop.pair.expired') : ready ? translate('desktop.pair.generating') : translate('desktop.pair.waitingNetwork');
  const linkMode = qrMode === 'link';
  // A troca de formato só faz sentido com o QR à vista e ninguém lendo ainda.
  const canSwitch = !blocked && state !== 'error' && !approval && !failed;
  const switchMode = () => setQrMode(linkMode ? 'text' : 'link');

  const content = completed ? <div className="mac-pair__success"><span><Check aria-hidden="true" /></span><p className="mac-pair__eyebrow">{translate('desktop.pair.completed')}</p><h3>{translate('desktop.pair.linked', { name: completed.name })}</h3><p>{translate('desktop.pair.completedDescription')}</p><button type="button" className="btn btn-primary" onClick={() => { onClose(); onDevices?.(); }}>{translate('desktop.pair.openDevices')}</button></div>
    : <div className="mac-pair" data-qr-mode={qrMode} style={{ '--pair-qr-size': `${qrSize}px` }}>
      <div className="mac-pair__copy">
        <span className="mac-pair__device"><Smartphone aria-hidden="true" /></span>
        <p className="mac-pair__eyebrow">{tunnel.desktopName}</p>
        <p className="mac-pair__lead">{translate(linkMode ? 'desktop.pair.linkInstructions' : 'desktop.pair.instructions')}</p>
        {linkMode ? <p className="mac-pair__link-note">{translate('desktop.pair.linkNotice', { version: PAIR_LINK_APP_VERSION })}</p> : null}
        {tunnel.preferences?.requireApproval ? <p className="mac-pair__approval-next">{translate('desktop.pair.approvalNext')}</p> : null}
        <dl className="mac-pair__reserve">
          <div><dt>{translate('desktop.access.direct')}</dt><dd><DirectValue snapshot={tunnel.snapshot} /></dd></div>
          <div><dt>{translate('desktop.access.reserve')}</dt><dd><ReserveValue tor={tor} /></dd></div>
        </dl>
        {reserveReady ? null : <p className="mac-pair__notice"><Info aria-hidden="true" /><span>{translate('desktop.pair.reserveNotice')}</span></p>}
      </div>
      <div className="mac-pair__visual">
        <div className={`mac-pair__qr${state === 'loading' ? ' is-loading' : ''}${blocked ? ' is-expired' : ''}`} style={{ '--pair-progress': `${Math.max(0, Math.min(1, clock.rotationSeconds / rotationOf(pair))) * 360}deg` }}>
          {pair?.payload && !blocked ? <canvas ref={canvasRef} width={qrSize} height={qrSize} aria-label={translate('desktop.pair.qrLabel')} /> : <div className="mac-pair__qr-placeholder" role="status">{placeholder}</div>}
        </div>
        {/* Durante o pedido de aprovação o giro espera, e os cronômetros saem
            da frente para o pedido caber sem rolar. */}
        {blocked || approval ? null : <div className="mac-pair__timers"><div><span>{translate('desktop.pair.newCodeIn')}</span><strong>{formatPairTime(Math.min(clock.rotationSeconds, clock.expirySeconds))}</strong></div><div><span>{translate('desktop.pair.remaining')}</span><strong>{formatPairTime(clock.expirySeconds)}</strong></div></div>}
        {blocked || approval ? null : <p className="mac-pair__timers-hint">{translate('desktop.pair.timersHint', { seconds: rotationOf(pair), minutes: Math.round(PAIR_TTL_SECONDS / 60) })}</p>}
        {canSwitch ? <button type="button" className="btn btn-quiet btn-sm mac-pair__mode" onClick={switchMode}>{linkMode ? <QrCode aria-hidden="true" /> : <Camera aria-hidden="true" />}{translate(linkMode ? 'desktop.pair.useText' : 'desktop.pair.useLink')}</button> : null}
        {networkDown ? <div className="mac-pair__problem">
          {reason ? <p className="mac-pair__error" role="alert">{reason}</p> : null}
          <p className="mac-pair__timers-hint">{logDirectory ? translate('desktop.pair.networkFailedLog', { path: logDirectory }) : translate('desktop.pair.networkFailedLogUnknown')}</p>
          <button type="button" className="btn btn-secondary" onClick={openDiagnostics}><Activity aria-hidden="true" />{translate('desktop.access.advanced')}</button>
        </div> : null}
        {approval ? <div className="mac-pair__approval" role="group" aria-label={translate('desktop.pair.request')}><div><ShieldCheck aria-hidden="true" /><span><strong>{approval.device?.name || translate('desktop.pair.newPhone')}</strong><small>{translate('desktop.pair.request')}</small></span></div><output aria-label={translate('desktop.pair.approvalCode')}>{approval.code}</output><p className="mac-pair__approval-hint">{translate('desktop.pair.confirmCode')}</p><div className="mac-pair__approval-actions"><button type="button" className="btn btn-quiet" onClick={() => decide(false)}>{translate('desktop.pair.deny')}</button><button type="button" className="btn btn-primary" onClick={() => decide(true)}>{translate('desktop.pair.authorize')}</button></div></div> : null}
        {failed ? <p className="mac-pair__error" role="alert">{translate('desktop.pair.failed')}</p> : null}
        {error && !networkDown ? <p className="mac-pair__error" role="alert">{error}</p> : null}
        {!networkDown && (state === 'error' || failed || expired) ? <button type="button" className={`btn ${expired ? 'btn-primary' : 'btn-secondary'}`} onClick={retry}><RefreshCw aria-hidden="true" />{translate('desktop.pair.generateAnother')}</button> : null}
      </div>
    </div>;

  return <AppModal open={open} title={translate('desktop.action.pairPhone')} onClose={onClose} maxWidth="md">{content}</AppModal>;
}
