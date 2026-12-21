// SPDX-License-Identifier: Apache-2.0
// Ponte do Tauri de mentira para check-restore-tail-browser.js, injetada antes
// da página. O app abre como se tivesse sido fechado com uma sessão de duas
// abas e outra de um terminal, todas com histórico longo gravado pelo Rust e
// sem PTY vivo. O sistema vem de ?restore-os=windows, macos ou linux.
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
      session('restore-tabs', 'C:/Users/exemplo/projeto', 'projeto', [['restore-tabs', ''], ['t_restore_server', 'Servidor']], 't_restore_server'),
      session('restore-single', 'C:/Users/exemplo/outra', 'outra', [['restore-single', '']], 'restore-single'),
    ],
  }));

  // Mais linhas que qualquer janela: o fim só aparece se a vista estiver nele.
  const history = (tag) => {
    let text = '';
    for (let line = 1; line <= 160; line += 1) text += `${tag} linha ${line}\r\n`;
    text += `PS C:\\projeto> echo FIM-${tag}\r\nFIM-${tag}\r\nPS C:\\projeto> `;
    return new TextEncoder().encode(text).buffer;
  };

  let next = 1;
  window.__restoreTail = { os, calls: [] };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback() { return next++; },
    unregisterCallback() {},
    convertFileSrc(path) { return path; },
    async invoke(cmd, args) {
      window.__restoreTail.calls.push(cmd);
      switch (cmd) {
        case 'app_platform':
          return { os, isMac: os === 'macos', home: 'C:/Users/exemplo', fileManager: 'Explorer', defaultShellFlavor: os === 'windows' ? 'powershell' : 'posix', sep: '/', osBuild: os === 'windows' ? 26100 : null };
        case 'pty_list': return [];
        // Gravado num tamanho menor que o painel, como o terminal embaixo do
        // grafo da documentação.
        case 'pty_saved': return { tag: args.tag, cwd: 'C:/Users/exemplo/projeto', cols: 90, rows: 12, updatedAtMs: now - 60000, historyBytes: 4096, resume: null };
        case 'pty_saved_history': return history(args.tag);
        case 'plugin:event|listen': return next++;
        default: return null;
      }
    },
  };
})();
