// SPDX-License-Identifier: Apache-2.0
// Ponte do Tauri de mentira para check-restore-tail-browser.js, injetada antes
// da página. O app abre como se tivesse sido fechado com uma sessão de três
// abas e outra de um terminal, todas com histórico longo gravado pelo Rust e
// sem PTY vivo. Aba nova abre um PTY de mentira, e cada chamada fica anotada
// com os argumentos. O sistema vem de ?restore-os=windows, macos ou linux.
(() => {
  const os = new URLSearchParams(window.location.search).get('restore-os') || 'macos';
  const now = Date.now();
  const session = (id, cwd, name, terminals, active) => ({
    id, cwd, name, customName: true, subtitle: '', color: null, icon: null, pinned: false, collapsed: false, createdAt: now,
    terminals: terminals.map(([tag, title]) => ({ id: tag, title, customTitle: Boolean(title), agent: null })),
    activeTerminalId: active,
  });
  localStorage.clear();
  localStorage.setItem('cialai_terminals_v3', JSON.stringify({
    version: 3,
    selectedId: 'restore-tabs',
    recent: [],
    sessions: [
      session('restore-tabs', 'C:/Users/exemplo/projeto', 'projeto', [['restore-tabs', ''], ['t_restore_server', 'Servidor'], ['t_restore_third', '']], 't_restore_server'),
      session('restore-single', 'C:/Users/exemplo/outra', 'outra', [['restore-single', '']], 'restore-single'),
      session('restore-short', 'C:/Users/exemplo/curta', 'curta', [['restore-short', '']], 'restore-short'),
    ],
  }));

  // A volta ao estado padrão que o Rust acrescenta ao ler o histórico, igual
  // a TERMINAL_RESET de journal.rs, terminando na descida ao pé da tela.
  const reset = os === 'windows'
    ? '\x1b[?1049l\x1b7\x1b[r\x1b8\x1b[?25h\x1b[?1l\x1b>\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?1004l\x1b[?2004l\x1b[>4;0m\x1b[?7h\x1b[0m\x1b[999B\r\n'
    : '\x1b[?2026l\x1b[?1049l\x1b7\x1b[r\x1b8\x1b[?25h\x1b[?1l\x1b>\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?1004l\x1b[?2004l\x1b[<u\x1b[>4;0m\x1b[?7h\x1b[0m\x1b[999B\r\n';
  // Mais linhas que qualquer janela: o fim só aparece se a vista estiver nele.
  // A sessão curta tem cinco linhas depois de um clear, gravadas num painel
  // mais alto que o de agora.
  const SHORT = ['PS C:\\curta> dir', 'curta linha 1', 'curta linha 2', 'curta linha 3', 'PS C:\\curta> '];
  const history = (tag) => {
    let text = '';
    if (tag === 'restore-short') {
      text = `antes do clear\r\n\x1b[H\x1b[2J\x1b[3J${SHORT.join('\r\n')}`;
    } else {
      for (let line = 1; line <= 160; line += 1) text += `${tag} linha ${line}\r\n`;
      text += `PS C:\\projeto> echo FIM-${tag}\r\nFIM-${tag}\r\nPS C:\\projeto> `;
    }
    return new TextEncoder().encode(text + reset).buffer;
  };

  let next = 1;
  let ptyId = 100;
  const alive = [];
  window.__restoreTail = { os, calls: [], short: SHORT };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback() { return next++; },
    unregisterCallback() {},
    convertFileSrc(path) { return path; },
    async invoke(cmd, args) {
      const { onOutput: _channel, ...rest } = args || {};
      window.__restoreTail.calls.push({ cmd, args: rest });
      switch (cmd) {
        case 'app_platform':
          return { os, isMac: os === 'macos', home: 'C:/Users/exemplo', fileManager: 'Explorer', defaultShellFlavor: os === 'windows' ? 'powershell' : 'posix', sep: '/', osBuild: os === 'windows' ? 26100 : null };
        case 'pty_list': return alive.map((info) => ({ ...info }));
        // Gravado num tamanho menor que o painel, como o terminal embaixo do
        // grafo da documentação. A sessão curta foi gravada mais alta, como
        // o painel sem a faixa de Abrir shell.
        case 'pty_saved': return { tag: args.tag, cwd: 'C:/Users/exemplo/projeto', cols: 90, rows: args.tag === 'restore-short' ? 48 : 12, updatedAtMs: now - 60000, historyBytes: 4096, resume: null };
        case 'pty_saved_history': return history(args.tag);
        case 'pty_spawn': {
          ptyId += 1;
          const info = { id: ptyId, pid: ptyId + 1000, tag: args.tag, cwd: args.cwd, cols: args.cols, rows: args.rows, ...(args.session ? { session: args.session } : {}) };
          alive.push(info);
          return { ...info };
        }
        case 'pty_resize': {
          const info = alive.find((entry) => entry.id === args.id);
          if (info) Object.assign(info, { cols: args.cols, rows: args.rows });
          return null;
        }
        case 'pty_attach': return { ...alive.find((entry) => entry.id === args.id) };
        case 'pty_metrics':
        case 'ai_usage':
        case 'agent_profiles':
          return [];
        case 'plugin:event|listen': return next++;
        default: return null;
      }
    },
  };
})();
