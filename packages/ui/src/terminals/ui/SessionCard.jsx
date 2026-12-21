// SPDX-License-Identifier: Apache-2.0
// Card de sessao: pequeno instrumento de acompanhamento. Nome da pasta em
// destaque, subtitulo dado pelo usuario, o que esta rodando, o estado em
// linguagem simples, um sinal de atencao quando houver e CPU e memoria
// reais. O que nao foi observado nao aparece.
//
// Com um agente reconhecido e o hook de linha de estado instalado, o card
// mostra tambem o modelo, quanto da janela de contexto ja foi usada, o custo
// estimado da sessao e o uso do plano. Sem o hook, um botao instala a linha
// de estado nos perfis do Claude Code.
//
// O card assina so a atividade da propria sessao: a saida dos outros
// terminais e as metricas dos outros cards nao o redesenham. As barras de
// atividade so animam com um processo rodando de verdade.
//
// Com varios terminais, o card mostra o estado do mais urgente, qual aba ele
// e, e a fileira de chips, um por terminal. Modelo, contexto e plano saem do
// card e ficam na dica da aba. O resumo so redesenha quando o que ele mostra
// muda; cada chip acompanha o proprio terminal.

import React, { memo, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Bell, CheckCircle2, ChevronDown, ChevronUp, MoreHorizontal, Pin, Power, Sparkles, XCircle } from 'lucide-react';
import { fmtCores, fmtCost, fmtCpu, fmtElapsed, fmtMemory, fmtPlan, fmtResetAt, shortPath } from '../files.js';
import { describe, revealTerminal, runningLabel, sessionPlan, sessionProfileLabel, sessionUsage, toggleCollapsed } from '../runtime.js';
import { metricsBreakdown, sessionSummary } from '../session-terminals.js';
import { sessionAccentStyle } from '../session-accent.js';
import { shownMetrics } from '../shown-metrics.js';
import { wasDragged } from '../drag.js';
import TerminalChips, { TerminalGlyph, terminalLook, useCardWatch } from './TerminalChips.jsx';
import { useToast } from '../../components/ui.jsx';
import { invoke, isTauri } from '../../lib/native.js';
import { platform } from '../../lib/platform.js';
import BrotoApprovals from '../../desktop/BrotoApprovals.jsx';
import ActivityIndicator from './ActivityIndicator.jsx';
import SessionIcon from './SessionIcon.jsx';
import { claudeHookMissingTitle } from '../claude-hook-help.js';
import { getLocale, translate, useI18n } from '../../shared/i18n.js';
import { DEFAULT_CRITICAL_LIMIT, DEFAULT_WATCH_LIMIT } from '../../notch/model.js';

// Toque longo que abre o menu de acoes, sem disparar selecao nem rolagem.
const LONG_PRESS_MS = 500;


function AttentionIcon({ kind }) {
  if (kind === 'finished') return <CheckCircle2 size={12} strokeWidth={2} aria-hidden="true" />;
  if (kind === 'error') return <XCircle size={12} strokeWidth={2} aria-hidden="true" />;
  return <Bell size={12} strokeWidth={2} aria-hidden="true" />;
}

// Quanto do plano do agente ja foi gasto. A janela mais curta, a da sessao,
// e a que aparece no card; as outras ficam na dica, junto do perfil, da
// pasta de configuracao e do modelo.
function planTitle(plan, activity, model) {
  const lines = [];
  const usage = activity?.usage || null;
  const profileName = sessionProfileLabel(activity) || activity?.profileName || usage?.profileName;
  const dir = usage?.configDir || activity?.configDir;
  lines.push(translate(dir ? 'terminal.plan.profilePath' : 'terminal.plan.profile', {
    profile: profileName || usage?.profile || activity?.profile,
    path: shortPath(dir),
  }));
  lines.push(translate(plan.plan ? 'terminal.plan.named' : 'terminal.plan.usage', {
    agent: activity?.agent || usage?.agent,
    plan: plan.plan,
  }));
  lines.push('');
  plan.windows.forEach((window) => {
    const reset = fmtResetAt(window.resetsAtMs);
    lines.push(translate(reset ? 'terminal.plan.renews' : 'terminal.plan.window', {
      label: window.label,
      usage: fmtPlan(window.percent),
      reset,
    }));
  });
  if (model) lines.push('', translate('terminal.plan.model', { model }));
  // Leitura velha aparece apagada e diz que esta velha: um numero antigo sem
  // aviso vale menos que nenhum numero.
  if (plan.stale) lines.push('', translate('terminal.profiles.stale'));
  if (plan.updatedAtMs) lines.push(translate('terminal.plan.updated', { time: fmtAgo(plan.updatedAtMs) }));
  return lines.join('\n');
}

function fmtAgo(ms) {
  const seconds = Math.max(0, Math.round((Date.now() - Number(ms)) / 1000));
  if (seconds < 90) return translate('terminal.plan.secondsAgo', { count: seconds.toLocaleString(getLocale()) });
  const minutes = Math.round(seconds / 60);
  if (minutes < 90) return translate('terminal.plan.minutesAgo', { count: minutes.toLocaleString(getLocale()) });
  return translate('terminal.plan.hoursAgo', { count: Math.round(minutes / 60).toLocaleString(getLocale()) });
}

// Agente com perfil conhecido, mas sem numero publicado para ele.
function missingTitle(activity) {
  const profile = activity.profileName || activity.profile;
  if (activity.agent === 'Claude Code') return claudeHookMissingTitle(profile, platform().os);
  if (activity.agent === 'Codex') return translate('terminal.plan.missingCodex', { path: shortPath(activity.configDir || '') });
  return undefined;
}

// Tom do numero de uso do plano, nas faixas padrao da Barra de IA: neutro
// abaixo de 60 por cento, atencao de 60 a 79 e alarme de 80 em diante. A tela
// de contas usa as mesmas.
export function planTone(percent) {
  if (percent >= DEFAULT_CRITICAL_LIMIT * 100) return 'bad';
  if (percent >= DEFAULT_WATCH_LIMIT * 100) return 'warn';
  return 'ok';
}

// Tom do contexto usado da conversa: nao e limite da conta, entao segue as
// faixas proprias, atencao a partir de 75 por cento e alarme a partir de 90.
function contextTone(percent) {
  if (percent >= 90) return 'bad';
  if (percent >= 75) return 'warn';
  return 'ok';
}


// Botao que instala a linha de estado nos perfis do Claude Code, so no app
// do computador: e onde os perfis moram e onde o comando existe.
function InstallHook({ activity }) {
  const notify = useToast();
  const [busy, setBusy] = useState(false);
  if (!isTauri()) return null;
  const install = async (event) => {
    event.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      const result = await invoke('ai_install_claude_hook');
      const count = Number(result?.installed) || 0;
      notify(count > 0 ? translate('terminal.plan.installed', { count: count.toLocaleString(getLocale()) }) : translate('terminal.plan.installNone'), count > 0 ? 'success' : 'warning');
    } catch (error) {
      notify(translate('terminal.plan.installFailed', { error: error?.message || String(error) }), 'warning');
    } finally { setBusy(false); }
  };
  return <button type="button" className="terminais-card__install" disabled={busy} title={`${translate('terminal.plan.installTitle')}\n${missingTitle(activity) || ''}`.trim()} onMouseDown={(event) => event.stopPropagation()} onClick={install}>
    <Sparkles size={11} strokeWidth={2} aria-hidden="true" />{translate(busy ? 'terminal.plan.installing' : 'terminal.plan.install')}
  </button>;
}

// Variaveis CSS com o tom da sessao: a cor escolhida, ou o rosa do Cialai.
// Vao inline no card, no cabecalho, no explorador e no menu da sessao, que
// levam a classe `session-scope`, entao cada sessao fica com o proprio tom.
export function accentStyle(session) {
  return sessionAccentStyle(session);
}

// Simbolo do Broto no card. Aberto, fica solto no canto de baixo; recolhido,
// entra na linha do nome, porque o canto de baixo deixa de existir.
function BrotoMark({ session, inline = false }) {
  const label = translate('desktop.brotos.origin', { name: session.brotoName || session.deviceId });
  return <span className={`terminais-card__broto${inline ? ' is-inline' : ''}`} role="img" aria-label={label} title={label} />;
}

// O que o card de uma sessao com varios terminais mostra, como texto: o
// terminal mais urgente, o estado dele, qual aba e, o tempo, a atencao e CPU e
// memoria somadas. O card so redesenha pelo `activity` quando isto muda.
export function multiCardKey(session) {
  const summary = sessionSummary(session);
  const terminal = summary.terminal;
  if (!terminal) return '';
  const status = describe(terminal);
  const elapsed = terminal.jobStartedAt && terminal.status === 'running' ? fmtElapsed(Date.now() - terminal.jobStartedAt) : '';
  const attention = terminal.attention;
  return [
    terminal.id, summary.state, status.code, status.label, status.tone, status.animated, terminal.status, terminal.error || '',
    terminalLook(terminal, session.cwd).key, elapsed, attention?.kind || '', attention?.message || '', shownMetrics(summary.metrics),
  ].join('|');
}

// Dica da linha de CPU e memória, COR-5: o total em núcleos e, com várias
// abas, o que cada uma pesa.
function metricsTitle(session) {
  return metricsBreakdown(session, {
    title: (terminal) => terminalLook(terminal, session.cwd).title,
    cpu: fmtCpu,
    cores: fmtCores,
    memory: fmtMemory,
    labels: { cpu: translate('terminal.common.cpu'), memory: translate('terminal.common.memory') },
  }) || undefined;
}

// Corpo do card de uma sessao com varios terminais: subtitulo, a linha de
// estado do terminal mais urgente com o tempo dele, qual aba e, a atencao
// pendente, os chips e CPU e memoria somadas.
function MultiTerminalBody({ session, summary, status, selected, touch, onOpen }) {
  const terminal = summary.terminal;
  const look = terminalLook(terminal, session.cwd);
  const elapsed = terminal.jobStartedAt && terminal.status === 'running' ? fmtElapsed(Date.now() - terminal.jobStartedAt) : null;
  const attention = terminal.attention;
  const cpu = summary.metrics.available && summary.metrics.cpu != null ? fmtCpu(summary.metrics.cpu, summary.metrics.cores) : null;
  const memory = summary.metrics.available && summary.metrics.memory > 0 ? fmtMemory(summary.metrics.memory) : null;
  return <>
    {session.subtitle ? <div className="terminais-card__subtitle">{session.subtitle}</div> : null}
    <div className="terminais-card__state">
      <ActivityIndicator tone={status.tone} animated={status.animated} />
      <span className={`terminais-card__status terminais-card__status--${status.tone}`} title={terminal.status === 'error' ? terminal.error : undefined}>{status.label}</span>
      {elapsed ? <span className="terminais-card__elapsed">{elapsed}</span> : null}
    </div>
    <div className="terminais-card__who">
      <TerminalGlyph kind={look.kind} size={11} />
      <span>{look.title}</span>
    </div>
    {attention && attention.kind !== 'exited' && attention.kind !== 'error' ? (
      <div className={`terminais-card__attention terminais-card__attention--${attention.kind}`}>
        <AttentionIcon kind={attention.kind} />
        <span>{attention.message}</span>
      </div>
    ) : null}
    <TerminalChips session={session} showActive={selected && !touch} onOpen={onOpen} />
    {cpu != null || memory != null ? (
      <div className="terminais-card__metrics" title={metricsTitle(session)}>
        {cpu != null ? <span><em>{translate('terminal.common.cpu')}</em> {cpu}</span> : null}
        {memory != null ? <span><em>{translate('terminal.common.memory')}</em> {memory}</span> : null}
      </div>
    ) : null}
  </>;
}

function SessionCard({
  order = 0,
  touch = false,
  session, selected, dragging, dropBefore, dropAfter, dropInto = false, renaming, onSelect, onMenu, onClose, onRename, onRenameDone,
  onDragStart,
}) {
  useI18n();
  // Atividade da propria sessao, as abas dela e os eventos de lista, raros,
  // que trazem nome, subtitulo, cor e fixacao mudados no mesmo objeto.
  useCardWatch(session, () => multiCardKey(session));
  // O chip seleciona a sessao e ativa aquela aba; o resto do clique do card,
  // como tirar o aviso e devolver o foco, vem pelo mesmo `onSelect`.
  const openTerminal = useCallback((tag) => {
    if (wasDragged()) return;
    revealTerminal(tag);
    onSelect(session.id);
  }, [session.id, onSelect]);
  // A dica do plano diz ha quanto tempo o numero foi lido. O card so redesenha
  // quando algo visivel muda, entao a dica se refaz quando o ponteiro chega.
  const [, refreshTitle] = useReducer((count) => count + 1, 0);
  const [draft, setDraft] = useState(session.name);
  const inputRef = useRef(null);
  // Toque longo no card abre o mesmo menu do botao de tres pontos. O timer e
  // cancelado por qualquer movimento ou pelo fim do toque, para nao roubar um
  // toque simples nem a rolagem da lista.
  const longPress = useRef(null);
  const cancelLongPress = () => { if (longPress.current) { clearTimeout(longPress.current); longPress.current = null; } };
  useEffect(() => cancelLongPress, []);

  useEffect(() => {
    if (!renaming) return undefined;
    setDraft(session.name);
    const timer = setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 20);
    return () => clearTimeout(timer);
  }, [renaming, session.name]);

  // O card mostra o terminal mais urgente da sessao, e CPU e memoria somam os
  // terminais. Com um terminal so, e ele, e o card sai igual ao de antes.
  const summary = sessionSummary(session);
  const terminal = summary.terminal;
  const multi = summary.count > 1;
  const status = describe(terminal);
  const running = runningLabel(terminal);
  const activity = terminal.activity;
  const cpu = summary.metrics.available && summary.metrics.cpu != null ? fmtCpu(summary.metrics.cpu, summary.metrics.cores) : null;
  const memory = summary.metrics.available && summary.metrics.memory > 0 ? fmtMemory(summary.metrics.memory) : null;
  const metricsUnavailable = terminal.status === 'running' && activity && !activity.available;
  // O uso e do agente, entao acompanha o nome dele na linha do que esta
  // rodando. A janela mais curta e a mostrada; as outras ficam na dica.
  // O plano da conta vem da mesma leitura da tela de contas, entao Claude
  // Code e Codex mostram o mesmo tipo de numero. O arquivo do proprio agente
  // continua sendo a fonte de modelo, contexto e custo, e a entrada e a da
  // conversa desta sessao, casada pelo id que o Rust le, nao pela pasta: dois
  // terminais na mesma pasta mostram cada um o seu.
  const plan = activity?.agent ? sessionPlan(activity) : null;
  const planWindow = plan?.windows?.[0] || null;
  const usage = activity?.usage?.windows?.length ? activity.usage : null;
  const detail = activity?.usage ? sessionUsage(activity) : null;
  const model = detail?.model || null;
  const context = detail?.contextUsedPercent != null ? fmtPlan(detail.contextUsedPercent) : null;
  const cost = detail?.costUsd != null ? fmtCost(detail.costUsd) : null;
  const missing = Boolean(activity?.agent && activity.profile && !planWindow);
  const showInstall = missing && activity.agent === 'Claude Code' && !touch && terminal.status === 'running';
  const profileLabel = sessionProfileLabel(activity);
  const elapsed = terminal.jobStartedAt && terminal.status === 'running' ? fmtElapsed(Date.now() - terminal.jobStartedAt) : null;
  const attention = terminal.attention;
  // Recolhido, o card fica com icone, nome e o botao de expandir. O ponto de
  // atividade continua na linha, para um agente que espera resposta nao
  // sumir da vista. O celular nao recolhe: o card dele ja e o resumo.
  const collapsed = Boolean(session.collapsed) && !touch;

  const classes = ['terminais-card', 'session-scope'];
  if (selected) classes.push('is-selected');
  if (dragging) classes.push('is-dragging');
  if (dropBefore) classes.push('is-drop-before');
  if (dropAfter) classes.push('is-drop-after');
  if (dropInto) classes.push('is-drop');
  if (attention) classes.push('has-attention', `has-attention--${attention.kind}`);
  if (session.pinned) classes.push('is-pinned');
  if (session.color) classes.push('has-color');
  if (collapsed) classes.push('is-collapsed');

  const commit = () => onRenameDone(draft);

  // Arraste por ponteiro para reordenar, no mousedown do card; o botao de
  // menu e o campo de renomear ficam de fora para continuarem clicaveis.
  return (
    <div
      className={classes.join(' ')}
      style={{ ...accentStyle(session), '--i': order }}
      role={touch ? 'button' : 'option'}
      aria-selected={touch ? undefined : selected}
      tabIndex={touch || selected ? 0 : -1}
      data-session-id={session.id}
      onClick={() => { if (wasDragged()) return; onSelect(session.id); }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(session.id); }
      }}
      onContextMenu={touch ? undefined : (event) => { event.preventDefault(); onMenu(session, { x: event.clientX, y: event.clientY, align: 'left' }); }}
      onPointerDown={touch && onMenu ? (event) => {
        if (event.target.closest?.('button')) return;
        cancelLongPress();
        longPress.current = setTimeout(() => { longPress.current = null; onMenu(session, { touch: true }); }, LONG_PRESS_MS);
      } : undefined}
      onPointerMove={touch && onMenu ? cancelLongPress : undefined}
      onPointerUp={touch && onMenu ? cancelLongPress : undefined}
      onPointerCancel={touch && onMenu ? cancelLongPress : undefined}
      onMouseDown={touch || renaming || !onDragStart ? undefined : (event) => {
        if (event.target.closest?.('button, input')) return;
        onDragStart(event, session);
      }}
      title={shortPath(session.cwd)}
    >
      {session.deviceId && session.id?.endsWith(':ia') ? <BrotoApprovals deviceId={session.deviceId} /> : null}
      {session.deviceId && !collapsed ? <BrotoMark session={session} /> : null}
      <div className="terminais-card__row">
        <SessionIcon session={session} size={15} className="terminais-card__icon" />
        {renaming ? (
          <input
            ref={inputRef}
            className="terminais-card__rename"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); commit(); }
              if (event.key === 'Escape') { event.preventDefault(); onRenameDone(null); }
            }}
            aria-label={translate('terminal.session.name')}
            spellCheck={false}
          />
        ) : (
          <span className="terminais-card__name" onDoubleClick={touch ? undefined : (event) => { event.stopPropagation(); onRename(session); }}>{session.name}</span>
        )}
        {session.pinned ? <Pin size={11} strokeWidth={2} className="terminais-card__pin" role="img" aria-label={translate('terminal.session.pinned')} /> : null}
        {session.deviceId && collapsed ? <BrotoMark session={session} inline /> : null}
        {collapsed ? (
          <span className="terminais-card__glance" role="img" aria-label={status.label} title={status.label}>
            <ActivityIndicator tone={status.tone} animated={status.animated} />
          </span>
        ) : null}
        {!touch ? <button
          type="button"
          className="terminais-card__expand"
          aria-expanded={!collapsed}
          aria-label={translate(collapsed ? 'terminal.session.expandCard' : 'terminal.session.collapseCard', { name: session.name })}
          title={translate(collapsed ? 'terminal.session.expandCard' : 'terminal.session.collapseCard', { name: session.name })}
          onClick={(event) => { event.stopPropagation(); toggleCollapsed(session.id); }}
        >
          {collapsed ? <ChevronDown size={14} strokeWidth={2} aria-hidden="true" /> : <ChevronUp size={14} strokeWidth={2} aria-hidden="true" />}
        </button> : null}
        {onMenu ? <button
          type="button"
          className="terminais-card__menu"
          aria-label={translate('terminal.session.actionsFor', { name: session.name })}
          onClick={(event) => {
            event.stopPropagation();
            if (touch) { onMenu(session, { touch: true }); return; }
            const rect = event.currentTarget.getBoundingClientRect();
            onMenu(session, { x: rect.right, y: rect.bottom + 4, align: 'right', flipOffset: rect.height + 8 });
          }}
        >
          <MoreHorizontal size={touch ? 20 : 14} strokeWidth={2} aria-hidden="true" />
        </button> : null}
      </div>
      {collapsed ? (multi ? <TerminalChips session={session} showActive={selected} onOpen={openTerminal} /> : null) : multi ? (
        <MultiTerminalBody session={session} summary={summary} status={status} selected={selected} touch={touch} onOpen={openTerminal} />
      ) : <>
      {session.subtitle ? <div className="terminais-card__subtitle">{session.subtitle}</div> : null}
      {running ? (
        <div className="terminais-card__running-row">
          <span className={`terminais-card__running${running.agent ? ' is-agent' : ''}`} title={running.agent && missing ? missingTitle(activity) : undefined}>{running.text}</span>
          {running.agent && planWindow ? (
            <span className={`terminais-card__plan terminais-card__plan--${planTone(planWindow.percent)}${plan.stale ? ' is-stale' : ''}`} title={planTitle(plan, activity, model)} onPointerEnter={refreshTitle}>
              {fmtPlan(planWindow.percent)}
            </span>
          ) : null}
          {running.agent && showInstall ? <InstallHook activity={activity} /> : null}
          {running.background ? <span className="terminais-card__running-note">{translate('terminal.session.background')}</span> : null}
          {elapsed && !running.background ? <span className="terminais-card__elapsed">{elapsed}</span> : null}
        </div>
      ) : null}
      {running?.agent && (model || context || cost || profileLabel) ? (
        <div className="terminais-card__agent-row">
          {model ? <span className="terminais-card__model" title={translate('terminal.session.model', { model })}>{model}</span> : null}
          {context ? <span className={`terminais-card__chip terminais-card__chip--${contextTone(detail.contextUsedPercent)}`} title={translate('terminal.session.contextTitle', { percent: context })}>{translate('terminal.session.context', { percent: context })}</span> : null}
          {cost ? <span className="terminais-card__chip" title={translate('terminal.session.costTitle', { amount: cost })}>{translate('terminal.session.cost', { amount: cost })}</span> : null}
          {profileLabel ? <span className="terminais-card__profile" title={translate(usage?.configDir ? 'terminal.session.profileWithPath' : 'terminal.session.profile', { profile: profileLabel, path: shortPath(usage?.configDir) })}>{profileLabel}</span> : null}
        </div>
      ) : null}
      {terminal.status === 'error' && onClose ? <button type="button" className="terminais-card__close btn btn-quiet btn-sm" onClick={(event) => { event.stopPropagation(); onClose(session); }}>
        <Power size={12} strokeWidth={2} aria-hidden="true" />{translate('terminal.menu.closeSession')}
      </button> : null}
      <div className="terminais-card__state">
        <ActivityIndicator tone={status.tone} animated={status.animated} />
        <span className={`terminais-card__status terminais-card__status--${status.tone}`} title={terminal.status === 'error' ? terminal.error : undefined}>{status.label}</span>
      </div>
      {attention && attention.kind !== 'exited' && attention.kind !== 'error' ? (
        <div className={`terminais-card__attention terminais-card__attention--${attention.kind}`}>
          <AttentionIcon kind={attention.kind} />
          <span>{attention.message}</span>
        </div>
      ) : null}
      {terminal.status === 'running' ? (
        <div className="terminais-card__metrics" title={metricsTitle(session)}>
          {cpu != null ? <span><em>{translate('terminal.common.cpu')}</em> {cpu}</span> : null}
          {memory != null ? <span><em>{translate('terminal.common.memory')}</em> {memory}</span> : null}
          {metricsUnavailable ? <span className="terminais-card__metrics-off">{translate('terminal.session.metricsUnavailable')}</span> : null}
          {!activity ? <span className="terminais-card__metrics-off">{translate('terminal.session.measuring')}</span> : null}
        </div>
      ) : null}
      </>}
    </div>
  );
}

export default memo(SessionCard);
