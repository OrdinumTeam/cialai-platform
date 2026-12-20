import type { DashboardMessage, DashboardSession, DashboardTerminal } from '../bridge/messages';
import { setLocale, t } from '../i18n';
import { CONTINUOUS_SNAPSHOT_MS, colorDot, noticesFor, parseNotificationPrefs } from './watch';

const quiet = { color: null, tone: null, icon: null, attention: null, turn: null, viewed: false, badge: null };

const window = (id: string, usedFraction: number) =>
  ({ id, label: id === 'session' ? 'Limite de 5 horas' : 'Limite semanal', usedFraction, resetsAtMs: 10, durationMs: null, headline: id === 'session', weekly: id === 'weekly' });
const snapshot = (sessions: [string, string][], used: number): DashboardMessage => ({
  type: 'dashboard', at: 1, projects: [], recent: [], badges: {},
  sessions: sessions.map(([id, status]) => ({ id, name: id === 's1' ? 'psicoapp' : '', cwd: '/p/frontend', status, agent: null, ...quiet })),
  accounts: [{ id: 'a', agent: 'codex', label: 'Trabalho', plan: 'Plus', active: true, state: 'ok', fetchedAtMs: 1,
    windows: [window('session', used), window('weekly', 0.1)], weeklyState: 'available' }]
});
const all = { sessions: true, usage: true, attention: true, sound: false };
const verde = { light: { base: '#1f9d5b', text: '#187a46' }, dark: { base: '#3ccf76', text: '#3ccf76' } };
const session = (fields: Partial<DashboardSession>): DashboardSession =>
  ({ id: 's1', name: 'site-exemplo', cwd: '/p/site', status: 'running', agent: 'claude', ...quiet, ...fields });
const withSessions = (at: number, sessions: DashboardSession[]): DashboardMessage =>
  ({ type: 'dashboard', at, projects: [], recent: [], accounts: [], sessions, badges: {} });

beforeEach(async () => { await setLocale('pt-BR'); });

test('reads stored preferences and falls back to everything off', () => {
  expect(parseNotificationPrefs(null)).toEqual({ sessions: false, usage: false, attention: false, sound: false });
  expect(parseNotificationPrefs('{broken')).toEqual({ sessions: false, usage: false, attention: false, sound: false });
  expect(parseNotificationPrefs('{"sessions":true,"usage":"yes"}')).toEqual({ sessions: true, usage: false, attention: false, sound: false });
  expect(parseNotificationPrefs('{"attention":true}')).toEqual({ sessions: false, usage: false, attention: true, sound: false });
  // O som nasce desligado e só liga com o verdadeiro guardado.
  expect(parseNotificationPrefs('{"attention":true,"sound":"yes"}').sound).toBe(false);
  expect(parseNotificationPrefs('{"attention":true,"sound":true}').sound).toBe(true);
});

test('the first reading of a computer never notifies', () => {
  expect(noticesFor(null, snapshot([['s1', 'exited']], 1), 'd', 'Mac', all, t)).toEqual([]);
});

test('a snapshot kept from an earlier opening is not a baseline for notices', () => {
  const before = snapshot([['s1', 'running']], 0.5);
  const after = (at: number) => ({ ...snapshot([['s1', 'exited']], 0.8), at });
  expect(noticesFor(before, after(before.at + CONTINUOUS_SNAPSHOT_MS + 1), 'd', 'Mac', all, t)).toEqual([]);
  expect(noticesFor(before, after(before.at - 1), 'd', 'Mac', all, t)).toEqual([]);
  expect(noticesFor(before, after(before.at + 60_000), 'd', 'Mac', all, t)).toHaveLength(2);
});

test('a reopened session that ends again gets a new notice key', () => {
  const ended = (at: number) => noticesFor({ ...snapshot([['s1', 'running']], 0.1), at }, { ...snapshot([['s1', 'exited']], 0.1), at: at + 1 }, 'd', 'Mac', all, t);
  expect(ended(1)[0]!.key).not.toBe(ended(120_000)[0]!.key);
});

test('a running session that ends or fails notifies; one that just disappears does not', () => {
  const before = snapshot([['s1', 'running'], ['s2', 'starting'], ['s3', 'running']], 0.1);
  const after = snapshot([['s1', 'exited'], ['s2', 'error']], 0.1);
  const notices = noticesFor(before, after, 'd', 'Mac de Foco', all, t);
  expect(notices.map(notice => notice.title)).toEqual(['psicoapp terminou', 'frontend parou com erro']);
  expect(notices[0]!.body).toBe('Sessão em Mac de Foco');
  expect(new Set(notices.map(notice => notice.key)).size).toBe(2);
  expect(noticesFor(before, after, 'd', 'Mac', { sessions: false, usage: true, attention: false, sound: false }, t)).toEqual([]);
  // Uma sessão que já tinha terminado não avisa de novo.
  expect(noticesFor(after, after, 'd', 'Mac', all, t)).toEqual([]);
});

test('usage notifies once when a window crosses the warning or the limit', () => {
  const near = noticesFor(snapshot([], 0.5), snapshot([], 0.8), 'd', 'Mac', all, t);
  expect(near).toEqual([expect.objectContaining({ title: 'Codex perto do limite', body: 'Limite de 5 horas da conta Trabalho em 80%' })]);
  const full = noticesFor(snapshot([], 0.5), snapshot([], 1), 'd', 'Mac', all, t);
  expect(full.map(notice => notice.title)).toEqual(['Codex chegou ao limite']);
  expect(noticesFor(snapshot([], 0.8), snapshot([], 0.9), 'd', 'Mac', all, t)).toEqual([]);
  expect(noticesFor(snapshot([], 0.5), snapshot([], 0.8), 'd', 'Mac', { sessions: true, usage: false, attention: false, sound: false }, t)).toEqual([]);
  // O âmbar, de 60%, não avisa: o primeiro aviso é o vermelho.
  expect(noticesFor(snapshot([], 0.5), snapshot([], 0.7), 'd', 'Mac', all, t)).toEqual([]);
});

test('the bell, a terminal notice and a finished command notify with the session name, color and target', () => {
  const before = withSessions(1000, [session({ color: 'verde', tone: verde })]);
  const bell = withSessions(2000, [session({ color: 'verde', tone: verde, attention: { kind: 'bell', at: 1500, message: '' } })]);
  const [notice] = noticesFor(before, bell, 'd', 'Mac de Foco', all, t);
  expect(notice).toEqual(expect.objectContaining({
    title: '🟢 site-exemplo', body: 'Pediu atenção', subtitle: 'Mac de Foco', color: '#1f9d5b', channel: 'attention',
    identifier: 'd:s1', target: { desktopId: 'd', sessionId: 's1' }
  }));
  // A mesma atenção no retrato seguinte não avisa de novo.
  expect(noticesFor(bell, { ...bell, at: 3000 }, 'd', 'Mac', all, t)).toEqual([]);
  const custom = withSessions(2000, [session({ attention: { kind: 'notify', at: 1600, message: 'Build pronto' } })]);
  expect(noticesFor(before, custom, 'd', 'Mac', all, t)[0]).toEqual(expect.objectContaining({ title: 'site-exemplo', body: 'Build pronto' }));
  const finished = withSessions(2000, [session({ attention: { kind: 'finished', at: 1700, message: '' } })]);
  expect(noticesFor(before, finished, 'd', 'Mac', all, t)[0]!.body).toBe('O comando terminou');
});

test('the agent waiting, asking for permission or finishing its answer notifies once per change', () => {
  const at = (time: number, fields: Partial<DashboardSession>) => withSessions(time, [session(fields)]);
  const busy = at(1000, { turn: { state: 'busy', waitingFor: null } });
  expect(noticesFor(busy, at(2000, { turn: { state: 'waiting', waitingFor: null } }), 'd', 'Mac', all, t)[0]!.body).toBe('Claude Code aguarda você');
  expect(noticesFor(busy, at(2000, { turn: { state: 'waiting', waitingFor: 'permission' } }), 'd', 'Mac', all, t)[0]!.body).toBe('Claude Code pede permissão');
  expect(noticesFor(busy, at(2000, { agent: 'codex', turn: { state: 'done', waitingFor: null } }), 'd', 'Mac', all, t)[0]!.body).toBe('Codex terminou a resposta');
  expect(noticesFor(busy, at(2000, { agent: null, turn: { state: 'done', waitingFor: null } }), 'd', 'Mac', all, t)[0]!.body).toBe('O agente terminou a resposta');
  // Começar a trabalhar, ou ficar parado, não é aviso; nem uma vez repetida.
  expect(noticesFor(at(1000, { turn: { state: 'idle', waitingFor: null } }), busy, 'd', 'Mac', all, t)).toEqual([]);
  expect(noticesFor(at(1000, { turn: { state: 'idle', waitingFor: null } }), at(2000, { turn: { state: 'done', waitingFor: null } }), 'd', 'Mac', all, t)).toEqual([]);
  expect(noticesFor(busy, { ...busy, at: 2000 }, 'd', 'Mac', all, t)).toEqual([]);
});

test('attention stays quiet when turned off, for the session being viewed and for a session that just appeared', () => {
  const before = withSessions(1000, [session({})]);
  const bell = (fields: Partial<DashboardSession>) => withSessions(2000, [session({ attention: { kind: 'bell', at: 1500, message: '' }, ...fields })]);
  expect(noticesFor(before, bell({}), 'd', 'Mac', { ...all, attention: false }, t)).toEqual([]);
  expect(noticesFor(before, bell({ viewed: true }), 'd', 'Mac', all, t)).toEqual([]);
  expect(noticesFor(withSessions(1000, []), bell({}), 'd', 'Mac', all, t)).toEqual([]);
  // O primeiro retrato, ou um guardado de outra abertura, não é base.
  expect(noticesFor(null, bell({}), 'd', 'Mac', all, t)).toEqual([]);
  expect(noticesFor(before, { ...bell({}), at: 1000 + CONTINUOUS_SNAPSHOT_MS + 1 }, 'd', 'Mac', all, t)).toEqual([]);
});

test('each session notice carries the image of its session, when the page sent one', () => {
  const png = 'iVBORw0KGgoAAAA';
  const before = withSessions(1000, [session({ id: 's1' }), session({ id: 's2', status: 'running' })]);
  const after: DashboardMessage = {
    ...withSessions(2000, [
      session({ id: 's1', badge: 'rocket:#1f9d5b', attention: { kind: 'bell', at: 1500, message: '' } }),
      session({ id: 's2', status: 'exited' })
    ]),
    badges: { 'rocket:#1f9d5b': png }
  };
  const notices = noticesFor(before, after, 'd', 'Mac', all, t);
  expect(notices.find(notice => notice.target?.sessionId === 's1' && notice.channel === 'attention')?.image).toBe(png);
  // Sessão sem imagem no retrato: o aviso sai sem ela.
  expect(notices.find(notice => notice.target?.sessionId === 's2')).not.toHaveProperty('image');
});

// Sessão com várias abas: os campos da sessão levam a mais urgente, e os
// avisos saem aba por aba, como monta packages/ui/src/mobile/dashboard-snapshot.js.
const tab = (id: string, fields: Partial<DashboardTerminal> = {}): DashboardTerminal =>
  ({ id, title: `aba ${id}`, status: 'running', agent: 'claude', state: 'running', attention: null, turn: null, viewed: false, active: false, ...fields });
const tabbed = (at: number, terminals: DashboardTerminal[], fields: Partial<DashboardSession> = {}) =>
  withSessions(at, [session({ terminalId: terminals[0]!.id, terminals, ...fields })]);
const busy = { state: 'busy' as const, waitingFor: null };
const asking = { state: 'waiting' as const, waitingFor: 'permission' };

test('a session without tabs keeps the notice key it had before the tabs', () => {
  const before = withSessions(1000, [session({})]);
  const [bell] = noticesFor(before, withSessions(2000, [session({ attention: { kind: 'bell', at: 1500, message: '' } })]), 'd', 'Mac', all, t);
  expect(bell).toEqual(expect.objectContaining({ key: 'd:s1:attention:1500', identifier: 'd:s1', target: { desktopId: 'd', sessionId: 's1' }, body: 'Pediu atenção' }));
  expect(bell!.target).not.toHaveProperty('terminalId');
  const [turn] = noticesFor(withSessions(1000, [session({ turn: busy })]), withSessions(2000, [session({ turn: asking })]), 'd', 'Mac', all, t);
  expect(turn!.key).toBe('d:s1:turn:waiting:1000');
});

test('a tab notice carries the tag in the key, says which tab and opens that tab', () => {
  const before = tabbed(1000, [tab('s1'), tab('t_2', { turn: busy })]);
  const after = tabbed(2000, [tab('s1'), tab('t_2', { title: 'Revisão', turn: asking })]);
  expect(noticesFor(before, after, 'd', 'Mac de Foco', all, t)).toEqual([expect.objectContaining({
    key: 'd:s1:t_2:turn:waiting:1000', identifier: 'd:s1:t_2', body: 'Claude Code pede permissão na aba Revisão',
    title: 'site-exemplo', subtitle: 'Mac de Foco', channel: 'attention', alert: 'approval',
    target: { desktopId: 'd', sessionId: 's1', terminalId: 't_2' }
  })]);
  // A mensagem do terminal perde o ponto final para a frase seguir.
  const notify = tabbed(2000, [tab('s1', { attention: { kind: 'notify', at: 1500, message: 'Build pronto.' } }), tab('t_2', { turn: busy })]);
  const [first] = noticesFor(before, notify, 'd', 'Mac', all, t);
  expect(first).toEqual(expect.objectContaining({ key: 'd:s1:s1:attention:1500', identifier: 'd:s1', body: 'Build pronto na aba aba s1' }));
});

test('two tabs asking for approval at the same time give two notices', () => {
  const before = tabbed(1000, [tab('s1', { turn: busy }), tab('t_2', { turn: busy })]);
  const after = tabbed(2000, [tab('s1', { title: 'API', turn: asking }), tab('t_2', { title: 'Web', turn: asking })]);
  const notices = noticesFor(before, after, 'd', 'Mac', all, t);
  expect(notices.map(notice => notice.body)).toEqual(['Claude Code pede permissão na aba API', 'Claude Code pede permissão na aba Web']);
  expect(new Set(notices.map(notice => notice.key)).size).toBe(2);
  expect(new Set(notices.map(notice => notice.identifier)).size).toBe(2);
  expect(notices.map(notice => notice.target?.terminalId)).toEqual(['s1', 't_2']);
  // O mesmo pedido no retrato seguinte não avisa de novo.
  expect(noticesFor(after, { ...after, at: 3000 }, 'd', 'Mac', all, t)).toEqual([]);
});

test('each tab uses its own viewed: looking at one tab does not silence another', () => {
  const before = tabbed(1000, [tab('s1', { turn: busy }), tab('t_2', { turn: busy })]);
  const after = tabbed(2000, [tab('s1', { turn: asking, viewed: true, active: true }), tab('t_2', { turn: asking })], { viewed: false });
  expect(noticesFor(before, after, 'd', 'Mac', all, t).map(notice => notice.target?.terminalId)).toEqual(['t_2']);
});

test('the app update does not repeat an old notice when a session gains tabs', () => {
  // Retrato de desktop 0.7.x, ou de antes da segunda aba, seguido do retrato com abas.
  const old = withSessions(1000, [session({ attention: { kind: 'bell', at: 900, message: '' }, turn: asking })]);
  const tabs = tabbed(2000, [tab('s1', { attention: { kind: 'bell', at: 900, message: '' }, turn: asking }), tab('t_2', { turn: asking })]);
  // A primeira aba é a sessão de antes, sem novidade; a aba nova ainda não avisa.
  expect(noticesFor(old, tabs, 'd', 'Mac', all, t)).toEqual([]);
  // E de volta a um terminal só, a aba que ficou é a mesma.
  expect(noticesFor(tabs, { ...old, at: 3000 }, 'd', 'Mac', all, t)).toEqual([]);
});

test('the tab title is plain bounded text', () => {
  const before = tabbed(1000, [tab('s1'), tab('t_2', { turn: busy })]);
  const title = `\u202eRevi\u0007são\u200f ${'x'.repeat(80)}`;
  const [notice] = noticesFor(before, tabbed(2000, [tab('s1'), tab('t_2', { title, turn: asking })]), 'd', 'Mac', all, t);
  const shown = notice!.body.replace('Claude Code pede permissão na aba ', '');
  expect(shown).toBe(`Revisão ${'x'.repeat(32)}`);
  expect(notice!.body).not.toMatch(/[\u0000-\u001f\u200e\u200f\u202a-\u202e]/);
  // Título vazio depois da limpeza vira a posição da aba.
  const [blank] = noticesFor(before, tabbed(2000, [tab('s1'), tab('t_2', { title: '\u200e\u0007', turn: asking })]), 'd', 'Mac', all, t);
  expect(blank!.body).toBe('Claude Code pede permissão na aba 2');
});

test('a tab tag outside the terminal tag format opens the session without a tab', () => {
  const before = tabbed(1000, [tab('s1'), tab('t 2', { turn: busy })]);
  const [notice] = noticesFor(before, tabbed(2000, [tab('s1'), tab('t 2', { turn: asking })]), 'd', 'Mac', all, t);
  expect(notice!.target).toEqual({ desktopId: 'd', sessionId: 's1' });
});

test('only approval, a delivered answer and an error are marked for sound', () => {
  const at = (time: number, fields: Partial<DashboardSession>) => withSessions(time, [session(fields)]);
  const alertOf = (before: DashboardMessage, after: DashboardMessage) => noticesFor(before, after, 'd', 'Mac', all, t).map(notice => notice.alert ?? null);
  expect(alertOf(at(1000, { turn: busy }), at(2000, { turn: asking }))).toEqual(['approval']);
  expect(alertOf(at(1000, { turn: busy }), at(2000, { turn: { state: 'waiting', waitingFor: null } }))).toEqual(['approval']);
  expect(alertOf(at(1000, { turn: busy }), at(2000, { turn: { state: 'done', waitingFor: null } }))).toEqual(['delivered']);
  expect(alertOf(at(1000, {}), at(2000, { attention: { kind: 'finished', at: 1500, message: '' } }))).toEqual(['delivered']);
  expect(alertOf(at(1000, {}), at(2000, { attention: { kind: 'bell', at: 1500, message: '' } }))).toEqual([null]);
  expect(alertOf(at(1000, {}), at(2000, { attention: { kind: 'notify', at: 1500, message: 'oi' } }))).toEqual([null]);
  expect(alertOf(at(1000, {}), at(2000, { status: 'error' }))).toEqual(['error']);
  expect(alertOf(at(1000, {}), at(2000, { status: 'exited' }))).toEqual([null]);
  expect(alertOf(snapshot([], 0.5), snapshot([], 1))).toEqual([null]);
});

test('a tab that stops while another runs is a tab notice; the session ends only with every tab', () => {
  const sessionsOnly = { sessions: true, usage: false, attention: false, sound: false };
  const before = tabbed(1000, [tab('s1'), tab('t_2', { title: 'Testes' })]);
  // O resumo da sessão passa a ser a aba com erro, mas a outra segue rodando.
  const failed = tabbed(2000, [tab('s1'), tab('t_2', { title: 'Testes', status: 'error', state: 'error' })], { status: 'error', terminalId: 't_2' });
  expect(noticesFor(before, failed, 'd', 'Mac', sessionsOnly, t)).toEqual([expect.objectContaining({
    key: 'd:session:s1:t_2:error:1000', title: 'A aba Testes de site-exemplo parou com erro', alert: 'error',
    target: { desktopId: 'd', sessionId: 's1', terminalId: 't_2' }
  })]);
  // Saída com código diferente de zero chega como estado `error`, e é erro como no computador.
  const nonzero = tabbed(2000, [tab('s1'), tab('t_2', { title: 'Testes', status: 'exited', state: 'error' })], { status: 'exited', terminalId: 't_2' });
  expect(noticesFor(before, nonzero, 'd', 'Mac', sessionsOnly, t)).toEqual([expect.objectContaining({
    key: 'd:session:s1:t_2:error:1000', title: 'A aba Testes de site-exemplo parou com erro', alert: 'error'
  })]);
  const clean = tabbed(2000, [tab('s1'), tab('t_2', { title: 'Testes', status: 'exited', state: 'idle' })]);
  expect(noticesFor(before, clean, 'd', 'Mac', sessionsOnly, t)).toEqual([expect.objectContaining({ title: 'A aba Testes de site-exemplo terminou' })]);
  expect(noticesFor(before, clean, 'd', 'Mac', sessionsOnly, t)[0]).not.toHaveProperty('alert');
  const ended = tabbed(3000, [tab('s1', { status: 'exited' }), tab('t_2', { status: 'exited' })], { status: 'exited' });
  expect(noticesFor({ ...before, at: 2000 }, ended, 'd', 'Mac', sessionsOnly, t)).toEqual([expect.objectContaining({
    key: 'd:session:s1:exited:2000', title: 'site-exemplo terminou', target: { desktopId: 'd', sessionId: 's1' }
  })]);
});

test('the color dot follows the hue of the session tone', () => {
  expect(['#4a8ae6', '#3ccf76', '#a78bfa', '#fb923c', '#facc15', '#f87171', '#9ca3af', '#2dd4bf', '#22d3ee'].map(colorDot))
    .toEqual(['🔵', '🟢', '🟣', '🟠', '🟡', '🔴', '⚪', '🟢', '🔵']);
  expect(colorDot('rosa')).toBe('');
});
