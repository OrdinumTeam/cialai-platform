import { isBrotoQrPayload, isTerminalTag, MAX_BADGE_LENGTH, pageMessageScript, parsePageMessage, shellMessageScript } from './messages';

describe('page bridge messages', () => {
  test('parses bounded auth requests', () => {
    expect(parsePageMessage('{"type":"auth","id":7,"level":"session","reason":"Abrir terminal"}'))
      .toEqual({ type: 'auth', id: 7, level: 'session', reason: 'Abrir terminal' });
  });

  test.each([
    '{"type":"auth","id":0,"level":"session","reason":"Terminal"}',
    '{"type":"auth","id":1,"level":"admin","reason":"Terminal"}',
    '{"type":"auth","id":1,"level":"session","reason":""}',
    '{"type":"auth","id":1,"level":"session","reason":"' + 'a'.repeat(161) + '"}',
    '{"type":"unknown"}',
    'not json'
  ])('rejects a malformed message', raw => {
    expect(parsePageMessage(raw)).toBeNull();
  });

  test('parses download and HTTPS external requests without widening their shape', () => {
    expect(parsePageMessage(JSON.stringify({
      type: 'download', name: 'dados.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dataUrl: 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,AA=='
    }))).toEqual({
      type: 'download', name: 'dados.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dataUrl: 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,AA=='
    });
    expect(parsePageMessage('{"type":"open-external","url":"https://ordinum.com.br"}'))
      .toEqual({ type: 'open-external', url: 'https://ordinum.com.br' });
    expect(parsePageMessage('{"type":"open-external","url":"javascript:alert(1)"}')).toBeNull();
  });

  test('parses an HTTPS URL download without exposing it to WebView fetch', () => {
    const raw = JSON.stringify({ type: 'download', name: 'dados.pdf',
      url: 'https://signed-storage.example/dados.pdf?signature=sensitive' });
    expect(parsePageMessage(raw)).toEqual({ type: 'download', name: 'dados.pdf',
      url: 'https://signed-storage.example/dados.pdf?signature=sensitive' });
  });

  test('requires MIME for inline data but permits a URL download to infer it from the name', () => {
    expect(parsePageMessage(JSON.stringify({ type: 'download', name: 'dados.txt',
      dataUrl: 'data:text/plain;base64,QQ==' }))).toBeNull();
    expect(parsePageMessage(JSON.stringify({ type: 'download', name: 'dados.txt',
      url: 'https://bucket.example/dados' }))).toEqual({
      type: 'download', name: 'dados.txt', url: 'https://bucket.example/dados'
    });
  });

  test('requires exactly one download source and restricts local HTTP to development', () => {
    const both = JSON.stringify({ type: 'download', name: 'dados.pdf', mime: 'application/pdf',
      url: 'https://signed-storage.example/dados.pdf', dataUrl: 'data:application/pdf;base64,AA==' });
    const local = JSON.stringify({ type: 'download', name: 'dados.pdf', mime: 'application/pdf',
      url: 'http://127.0.0.1:47400/dados.pdf' });
    expect(parsePageMessage(both)).toBeNull();
    expect(parsePageMessage(local)).toBeNull();
    expect(parsePageMessage(local, true)).toEqual({ type: 'download', name: 'dados.pdf', mime: 'application/pdf',
      url: 'http://127.0.0.1:47400/dados.pdf' });
    expect(parsePageMessage(JSON.stringify({ type: 'download', name: 'dados.pdf', mime: 'application/pdf',
      url: 'http://192.168.1.10/dados.pdf' }), true)).toBeNull();
  });

  test('serializes shell state as an inert JavaScript invocation', () => {
    const script = shellMessageScript({ type: 'shell', platform: 'ios', version: '1.0.0',
      desktopId: 'd_test', unlocked: false, theme: 'dark' });
    expect(script).toContain('window.__cialaiShellReceive');
    expect(script).toContain('"unlocked":false');
    expect(script).toContain('"theme":"dark"');
    expect(script.endsWith('true;')).toBe(true);
  });

  test('accepts only the exact navigate back message', () => {
    expect(parsePageMessage('{"type":"navigate-back"}')).toEqual({ type: 'navigate-back' });
    expect(parsePageMessage('{"type":"navigate-back","url":"https://evil.example"}')).toBeNull();
    expect(pageMessageScript({ type: 'navigate-back' })).toContain('navigate-back');
  });

  test('accepts only the exact view message with a pane the shell knows', () => {
    expect(parsePageMessage('{"type":"view","pane":"terminal"}')).toEqual({ type: 'view', pane: 'terminal' });
    expect(parsePageMessage('{"type":"view","pane":"list"}')).toEqual({ type: 'view', pane: 'list' });
    expect(parsePageMessage('{"type":"view","pane":"files"}')).toEqual({ type: 'view', pane: 'files' });
    expect(parsePageMessage('{"type":"view","pane":"preview"}')).toBeNull();
    expect(parsePageMessage('{"type":"view","pane":"terminal","url":"https://evil.example"}')).toBeNull();
    expect(parsePageMessage('{"type":"view"}')).toBeNull();
  });

  test('accepts only the Broto QR text and hands it to the page as an inert intent', () => {
    const payload = `CIALAIQ1.${'A'.repeat(40)}_-${'z'.repeat(40)}`;
    expect(isBrotoQrPayload(payload)).toBe(true);
    expect(isBrotoQrPayload(`CIALAIQ1.${'A'.repeat(1191)}`)).toBe(true);
    for (const value of [`CIALAIQ1.${'A'.repeat(1192)}`, 'CIALAIQ1.', 'CIALAIQ1.abc==', 'CIALAIQ1.a b', 'CIALAIB2.abc', 'cialaiq1.abc', '', null, 42]) {
      expect(isBrotoQrPayload(value)).toBe(false);
    }
    const script = pageMessageScript({ type: 'intent', intent: { id: 'i1', kind: 'broto-qr', payload } });
    expect(script).toContain(`"payload":"${payload}"`);
    expect(script.endsWith('true;')).toBe(true);
  });

  test('a terminal tag follows the rule of the desktop journal', () => {
    for (const value of ['s1', 't_mjq2x9abcd', 's_lz3k-9', 'x'.repeat(80)]) expect(isTerminalTag(value)).toBe(true);
    for (const value of ['', 'x'.repeat(81), 't 1', 't/1', 't.1', '../s1', 'aba\u202e', 'ação', null, 42, undefined]) {
      expect(isTerminalTag(value)).toBe(false);
    }
    const script = pageMessageScript({ type: 'intent', intent: { id: 'n1', kind: 'session', sessionId: 's1', terminalId: 't_2' } });
    expect(script).toContain('"kind":"session","sessionId":"s1","terminalId":"t_2"');
  });

  test('accepts a picked project folder only with a path inside the limit', () => {
    expect(parsePageMessage('{"type":"project-picked","path":"/p/alfa","name":"alfa"}')).toEqual({ type: 'project-picked', path: '/p/alfa', name: 'alfa' });
    expect(parsePageMessage('{"type":"project-picked","path":"","name":"alfa"}')).toBeNull();
    expect(parsePageMessage(JSON.stringify({ type: 'project-picked', path: `/${'x'.repeat(600)}`, name: 'x' }))).toBeNull();
    expect(parsePageMessage('{"type":"project-picked","path":"/p/alfa"}')).toBeNull();
  });

  describe('dashboard snapshot', () => {
    const valid = {
      type: 'dashboard', at: 1000,
      accounts: [{ id: 'codex', agent: 'codex', label: 'Codex', plan: 'plus', active: true, state: 'ok', fetchedAtMs: 900,
        windows: [{ id: 'session', label: 'Limite de 5 horas', usedFraction: 0.19, resetsAtMs: 5000, durationMs: 18000000, headline: true, weekly: false }] }],
      projects: [{ name: 'psicoapp', path: '/p/psicoapp', root: '~/p' }],
      sessions: [{ id: 's1', name: 'psicoapp', cwd: '/p/psicoapp', status: 'running', agent: null }],
      recent: ['/p/psicoapp']
    };

    // Página anterior aos avisos de atenção: sem estado semanal nem os campos
    // novos da sessão, que chegam nulos.
    const older = {
      ...valid,
      accounts: [{ ...valid.accounts[0], weeklyState: 'unknown' }],
      sessions: [{ ...valid.sessions[0], color: null, tone: null, icon: null, attention: null, turn: null, viewed: false, badge: null }],
      badges: {}
    };

    test('accepts the shape the page sends', () => {
      expect(parsePageMessage(JSON.stringify(valid))).toEqual(older);
    });

    test('reads the session tone, icon, attention and agent turn, and the weekly state', () => {
      const tone = { light: { base: '#1f9d5b', text: '#187a46' }, dark: { base: '#3ccf76', text: '#3ccf76' } };
      const session = { ...valid.sessions[0], color: 'verde', tone, icon: 'rocket',
        attention: { kind: 'bell', at: 1200, message: 'Pediu atenção' }, turn: { state: 'waiting', waitingFor: 'permission' }, viewed: true };
      const raw = { ...valid, accounts: [{ ...valid.accounts[0], weeklyState: 'none' }], sessions: [session] };
      const parsed = parsePageMessage(JSON.stringify(raw));
      expect(parsed).toEqual({ ...raw, sessions: [{ ...session, badge: null }], badges: {} });
    });

    test('reads the session images once by key and links each session to its own', () => {
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const raw = {
        ...valid,
        sessions: [
          { ...valid.sessions[0], badge: 'terminal:#1a4fa0' },
          { ...valid.sessions[0], id: 's2', badge: 'rocket:#1f9d5b' },
          { ...valid.sessions[0], id: 's3', badge: '../x' }
        ],
        badges: { 'terminal:#1a4fa0': png, 'BAD KEY': png, 'zap:#ffffff': 'not-a-png', 'star:#000000': `${png.slice(0, 20)}${'A'.repeat(MAX_BADGE_LENGTH)}` }
      };
      const parsed = parsePageMessage(JSON.stringify(raw));
      expect(parsed?.type === 'dashboard' && parsed.badges).toEqual({ 'terminal:#1a4fa0': png });
      // Chave sem imagem, ou fora do formato, deixa a sessão sem imagem, e o retrato continua.
      expect(parsed?.type === 'dashboard' && parsed.sessions.map(session => session.badge)).toEqual(['terminal:#1a4fa0', null, null]);
      const broken = parsePageMessage(JSON.stringify({ ...valid, badges: 'x' }));
      expect(broken?.type === 'dashboard' && broken.badges).toEqual({});
    });

    test('a weekly window from an older page counts as available', () => {
      const raw = { ...valid, accounts: [{ ...valid.accounts[0], windows: [{ ...valid.accounts[0]!.windows[0], weekly: true }] }] };
      const parsed = parsePageMessage(JSON.stringify(raw));
      expect(parsed?.type === 'dashboard' && parsed.accounts[0]?.weeklyState).toBe('available');
    });

    test('new session fields out of shape become empty without rejecting the snapshot', () => {
      const session = { ...valid.sessions[0], color: 'Verde!', tone: { light: { base: 'green', text: '#000000' } }, icon: '../x',
        attention: { kind: 'siren', at: 1 }, turn: { state: 'sleeping' }, viewed: 'yes' };
      const parsed = parsePageMessage(JSON.stringify({ ...valid, sessions: [session] }));
      expect(parsed?.type === 'dashboard' && parsed.sessions[0]).toEqual(older.sessions[0]);
      const long = parsePageMessage(JSON.stringify({ ...valid, sessions: [{ ...valid.sessions[0], attention: { kind: 'notify', at: 5, message: 'x'.repeat(400) } }] }));
      expect(long?.type === 'dashboard' && long.sessions[0]?.attention?.message).toHaveLength(160);
    });

    // Sessão com várias abas, como monta packages/ui/src/mobile/dashboard-snapshot.js:
    // os campos da sessão levam a aba mais urgente, e as abas vêm na ordem da fileira.
    const tab = (id: string, fields: Record<string, unknown> = {}) => ({
      id, title: `aba ${id}`, status: 'running', agent: 'claude', state: 'running', attention: null, turn: null,
      viewed: false, active: false, ...fields
    });
    const tabs = [
      tab('s1', { active: true, turn: { state: 'busy', waitingFor: null } }),
      tab('t_mjq2x9abcd', { state: 'approval', title: 'Revisão', turn: { state: 'waiting', waitingFor: 'permission' },
        attention: { kind: 'notify', at: 1500, message: 'Pede permissão' } })
    ];
    const multi = { ...older.sessions[0], terminalId: 't_mjq2x9abcd', terminals: tabs };
    const withTabs = (fields: Record<string, unknown>) => parsePageMessage(JSON.stringify({ ...valid, sessions: [{ ...valid.sessions[0], ...fields }] }));

    test('reads the tabs of a session with more than one terminal', () => {
      const parsed = withTabs({ terminalId: multi.terminalId, terminals: tabs });
      expect(parsed?.type === 'dashboard' && parsed.sessions[0]).toEqual(multi);
      // Dezesseis abas ainda cabem.
      const sixteen = Array.from({ length: 16 }, (_, index) => tab(index ? `t_${index}` : 's1'));
      const full = withTabs({ terminalId: 's1', terminals: sixteen });
      expect(full?.type === 'dashboard' && full.sessions[0]?.terminals).toHaveLength(16);
      // A aba resumida pode ser uma das que passaram das 16.
      const beyond = withTabs({ terminalId: 't_20', terminals: sixteen });
      expect(beyond?.type === 'dashboard' && beyond.sessions[0]?.terminalId).toBe('t_20');
    });

    test('a desktop 0.7.x sends no tabs and each session stays one terminal', () => {
      const parsed = parsePageMessage(JSON.stringify(valid));
      expect(parsed?.type === 'dashboard' && parsed.sessions[0]).toEqual(older.sessions[0]);
      expect(parsed?.type === 'dashboard' && parsed.sessions[0]).not.toHaveProperty('terminals');
      expect(parsed?.type === 'dashboard' && parsed.sessions[0]).not.toHaveProperty('terminalId');
    });

    test.each([
      ['tabs that are not a list', { terminalId: 's1', terminals: {} }],
      ['a single tab', { terminalId: 's1', terminals: [tabs[0]] }],
      ['seventeen tabs', { terminalId: 's1', terminals: Array.from({ length: 17 }, (_, index) => tab(index ? `t_${index}` : 's1')) }],
      ['tabs without the summarized tag', { terminals: tabs }],
      ['an empty summarized tag', { terminalId: '', terminals: tabs }],
      ['a summarized tag that is not text', { terminalId: 7, terminals: tabs }],
      ['a tag without the tabs', { terminalId: 's1' }],
      ['a repeated tag', { terminalId: 's1', terminals: [tabs[0], tab('s1')] }],
      ['two active tabs', { terminalId: 's1', terminals: [tabs[0], { ...tabs[1], active: true }] }],
      ['a tab with an empty tag', { terminalId: 's1', terminals: [tabs[0], tab('')] }],
      ['a tab tag over the limit', { terminalId: 's1', terminals: [tabs[0], tab('x'.repeat(513))] }],
      ['a title over the limit', { terminalId: 's1', terminals: [tabs[0], tab('t_2', { title: 'x'.repeat(513) })] }],
      ['an unknown state', { terminalId: 's1', terminals: [tabs[0], tab('t_2', { state: 'sleeping' })] }],
      ['the session tone used as state', { terminalId: 's1', terminals: [tabs[0], tab('t_2', { state: undefined, tone: 'approval' })] }],
      ['an unknown agent', { terminalId: 's1', terminals: [tabs[0], tab('t_2', { agent: 'gemini' })] }],
      ['an attention out of shape', { terminalId: 's1', terminals: [tabs[0], tab('t_2', { attention: { kind: 'siren', at: 1, message: '' } })] }],
      ['an attention message over 160', { terminalId: 's1', terminals: [tabs[0], tab('t_2', { attention: { kind: 'bell', at: 1, message: 'x'.repeat(161) } })] }],
      ['a turn out of shape', { terminalId: 's1', terminals: [tabs[0], tab('t_2', { turn: { state: 'waiting', waitingFor: 'x'.repeat(41) } })] }],
      ['viewed that is not a boolean', { terminalId: 's1', terminals: [tabs[0], tab('t_2', { viewed: 'yes' })] }],
      ['a tab that is not an object', { terminalId: 's1', terminals: [tabs[0], 'aba'] }]
    ])('tabs with %s drop only the tabs and keep the session and the snapshot', (_name, fields) => {
      const parsed = withTabs(fields);
      expect(parsed).not.toBeNull();
      expect(parsed?.type === 'dashboard' && parsed.sessions[0]).toEqual(older.sessions[0]);
    });

    test('reads a page without recent folders as an empty list', () => {
      const { recent: _recent, ...withoutRecent } = valid;
      expect(parsePageMessage(JSON.stringify(withoutRecent))).toEqual({ ...older, recent: [] });
    });

    test('clamps the used fraction', () => {
      const raw = { ...valid, accounts: [{ ...valid.accounts[0], windows: [{ ...valid.accounts[0]!.windows[0], usedFraction: 1.7 }] }] };
      const parsed = parsePageMessage(JSON.stringify(raw));
      expect(parsed?.type === 'dashboard' && parsed.accounts[0]?.windows[0]?.usedFraction).toBe(1);
    });

    test.each([
      ['an unknown agent', { accounts: [{ ...valid.accounts[0], agent: 'gemini' }] }],
      ['an unknown reading state', { accounts: [{ ...valid.accounts[0], state: 'great' }] }],
      ['a fraction that is not a number', { accounts: [{ ...valid.accounts[0], windows: [{ ...valid.accounts[0]!.windows[0], usedFraction: '19%' }] }] }],
      ['a project without path', { projects: [{ name: 'x', path: '', root: '' }] }],
      ['too many projects', { projects: Array.from({ length: 401 }, (_, index) => ({ name: `p${index}`, path: `/p${index}`, root: '' })) }],
      ['a text over the limit', { sessions: [{ ...valid.sessions[0], name: 'x'.repeat(513) }] }],
      ['a missing time', { at: 0 }],
      ['accounts that are not a list', { accounts: {} }],
      ['too many recent folders', { recent: Array.from({ length: 11 }, (_, index) => `/r${index}`) }],
      ['an empty recent folder', { recent: [''] }]
    ])('rejects the whole snapshot with %s', (_name, change) => {
      expect(parsePageMessage(JSON.stringify({ ...valid, ...change }))).toBeNull();
    });
  });
});
