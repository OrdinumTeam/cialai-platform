// SPDX-License-Identifier: Apache-2.0
// Ponte do Tauri de mentira para medir o Cialai parado com muitas abas,
// injetada antes da página. O app abre com `idle-sessions` sessões de
// `idle-tabs` terminais cada uma, todos com PTY vivo e um Claude Code parado,
// como na medição da 0.7.3. As métricas voltam sempre iguais, então nada que
// a tela mostra muda: qualquer trabalho da página durante a espera é custo do
// app, não do que ele mostra.
//
// `window.__idleTabs` guarda a contagem de chamadas por comando, os canais de
// saída vivos, `output(tag, texto)`, que manda saída a um terminal como o
// Rust mandaria, e `turn(tag, estado, cpu)`, que muda o turno do agente.
// Fechar um PTY manda o fim do canal, como o Rust faz ao soltar o `Channel`,
// e o Tauri tira o callback do registro.
(() => {
  const params = new URLSearchParams(window.location.search);
  const sessions = Math.max(1, Number(params.get('idle-sessions')) || 1);
  const tabs = Math.max(1, Number(params.get('idle-tabs')) || 1);
  const withAgent = params.get('idle-agent') !== '0';
  const now = Date.now();
  const cwd = (index) => `/Users/exemplo/projeto-${index}`;
  const tagOf = (session, tab) => (tab === 0 ? `idle_s${session}` : `t_idle_s${session}_${tab}`);
  const list = [];
  for (let s = 0; s < sessions; s += 1) {
    const terminals = [];
    for (let t = 0; t < tabs; t += 1) terminals.push({ id: tagOf(s, t), title: '', customTitle: false, agent: null });
    list.push({
      id: tagOf(s, 0), cwd: cwd(s), name: `projeto-${s}`, customName: true, subtitle: '', color: null, icon: null,
      pinned: false, collapsed: false, createdAt: now, terminals, activeTerminalId: terminals[0].id,
    });
  }
  // Com `idle-seed=0` nada fica gravado: os PTYs vivos chegam pela lista do
  // Rust e o app adota todos de uma vez, como depois de recarregar a página.
  localStorage.clear();
  if (params.get('idle-seed') !== '0') localStorage.setItem('cialai_terminals_v3', JSON.stringify({ version: 3, selectedId: list[0].id, recent: [], sessions: list }));

  let nextCallback = 1;
  let nextPty = 100;
  const callbacks = new Map();
  const channels = new Map();
  const alive = [];
  const calls = {};
  const encoder = new TextEncoder();
  for (const session of list) {
    session.terminals.forEach((terminal) => {
      nextPty += 1;
      alive.push({ id: nextPty, pid: nextPty + 1000, tag: terminal.id, cwd: session.cwd, cols: 120, rows: 32, ...(terminal.id !== session.id ? { session: session.id } : {}) });
    });
  }

  // O canal do Tauri numera as mensagens e só entrega na ordem.
  const send = (id, message) => {
    const channel = channels.get(id);
    const callback = channel && callbacks.get(channel.ref);
    if (!callback) return false;
    callback({ index: channel.index, message });
    channel.index += 1;
    return true;
  };
  const end = (id) => {
    const channel = channels.get(id);
    if (!channel) return;
    channels.delete(id);
    callbacks.get(channel.ref)?.({ index: channel.index, end: true });
  };
  const bind = (info, onOutput) => {
    if (!onOutput) return;
    end(info.id);
    channels.set(info.id, { ref: onOutput.id, index: 0 });
    send(info.id, encoder.encode('claude> ').buffer);
  };
  // Turno e CPU por tag, mudados por `turn(tag, estado, cpu)`: o agente que
  // trabalha numa aba fora da vista.
  const turns = new Map();
  // Aba aberta pelo mais é um shell no prompt, sem agente: fechar não pede
  // confirmação.
  const metric = (info) => {
    const turn = turns.get(info.tag);
    const agent = withAgent && !info.spawned;
    return {
      id: info.id, tag: info.tag, available: true, cpuPercent: turn?.cpu ?? 0, memoryBytes: 48 * 1024 * 1024, processes: 2,
      shellCwd: info.cwd,
      foreground: agent ? { pid: info.pid + 1, name: 'claude', command: 'claude', agent: 'Claude Code', cwd: info.cwd, stopped: false } : null,
      agent: agent ? 'Claude Code' : null,
      agentTurn: agent ? { state: turn?.state || 'idle', sinceMs: turn?.since ?? now - 600000 } : null,
      outputAgeMs: turn?.state === 'busy' ? 0 : 600000,
    };
  };

  window.__idleTabs = {
    sessions, tabs, calls, alive, channels, callbacks,
    turn(tag, state, cpu = 0) { turns.set(tag, { state, cpu, since: Date.now() }); },
    output(tag, text) {
      const info = alive.find((entry) => entry.tag === tag);
      return info ? send(info.id, encoder.encode(text).buffer) : false;
    },
  };
  // Como no Tauri, o id do evento é o do callback, e desligar o ouvinte tira
  // o callback do registro.
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener(_event, id) { callbacks.delete(id); } };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    callbacks,
    transformCallback(callback) {
      const id = nextCallback;
      nextCallback += 1;
      callbacks.set(id, callback);
      return id;
    },
    unregisterCallback(id) { callbacks.delete(id); },
    convertFileSrc(path) { return path; },
    async invoke(cmd, args) {
      calls[cmd] = (calls[cmd] || 0) + 1;
      switch (cmd) {
        case 'app_platform':
          return { os: 'macos', isMac: true, home: '/Users/exemplo', fileManager: 'Finder', defaultShellFlavor: 'posix', sep: '/', osBuild: null };
        case 'pty_list': return alive.map((info) => ({ ...info }));
        case 'pty_saved': return null;
        case 'pty_spawn': {
          nextPty += 1;
          const info = { id: nextPty, pid: nextPty + 1000, tag: args.tag, cwd: args.cwd, cols: args.cols, rows: args.rows, ...(args.session ? { session: args.session } : {}) };
          alive.push(info);
          bind(info, args.onOutput);
          Object.defineProperty(info, 'spawned', { value: true });
          return { ...info };
        }
        case 'pty_attach': {
          const info = alive.find((entry) => entry.id === args.id);
          if (!info) throw new Error('pty_not_found');
          bind(info, args.onOutput);
          return { ...info };
        }
        case 'pty_kill': {
          const index = alive.findIndex((entry) => entry.id === args.id);
          if (index >= 0) {
            send(args.id, { type: 'exit', code: 0, requested: true });
            end(args.id);
            alive.splice(index, 1);
          }
          return null;
        }
        case 'pty_resize': {
          const info = alive.find((entry) => entry.id === args.id);
          if (info) Object.assign(info, { cols: args.cols, rows: args.rows });
          return null;
        }
        case 'pty_metrics': return alive.map(metric);
        case 'pty_presentation': return 1;
        // Rede pronta, como no app parado: o ponto da barra não pulsa.
        case 'tunnel_call':
          if (args?.command === 'devices.list') return { devices: [] };
          if (String(args?.command || '').startsWith('net.')) {
            return { state: 'ready', direct: { state: 'listening', port: 4740, candidates: [] }, tor: { state: 'ready', progress: 100, published: true, onion: 'exemplo.onion' }, mdns: { state: 'announcing' }, edge: { state: 'running' }, sessions: { direct: 0, tor: 0 } };
          }
          return null;
        case 'ai_usage':
        case 'agent_profiles':
          return [];
        case 'plugin:event|listen': return args.handler;
        default: return null;
      }
    },
  };
})();
