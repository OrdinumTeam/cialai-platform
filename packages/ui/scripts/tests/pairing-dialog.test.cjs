// SPDX-License-Identifier: Apache-2.0
// Diálogo de pareamento com a rede caída: o lugar do QR mostra o motivo real,
// a pasta do app.log e o atalho para o diagnóstico, em vez de ficar em
// "Preparando a conexão…" sem explicação, como acontecia no Linux quando o
// sidecar ou o bundle do celular não eram encontrados.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { build } = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const entry = path.resolve(__dirname, '../../src/desktop/PairingDialog.jsx');
const source = readFileSync(entry, 'utf8');

// A ponte, o contexto do túnel e o modal do MUI ficam de fora: o teste olha o
// que o diálogo decide mostrar a partir do retrato da rede.
const mocks = {
  TunnelContext: `export const useTunnel = () => globalThis.fixture.tunnel;
    export const tunnelErrorMessage = (error) => String(error?.message || error);`,
  ui: `import React from 'react';
    export const AppModal = ({ title, children }) => React.createElement('section', { 'data-title': title }, children);
    export const useToast = () => () => {};`,
  platform: `export const platform = () => ({ os: globalThis.fixture.os || 'linux' });`,
  native: `export const invoke = (command) => globalThis.fixture.invoke(command);
    export const isTauri = () => globalThis.fixture.tauri;`,
};

// `qrDefault` troca PAIR_QR_DEFAULT no build do teste, para provar que mudar
// só a constante muda o formato com que o diálogo abre.
const DEFAULT_LINE = "export const PAIR_QR_DEFAULT = 'link';";

async function load({ qrDefault } = {}) {
  const result = await build({
    entryPoints: [entry],
    bundle: true, write: false, format: 'cjs', external: ['react', 'react-dom', 'lucide-react', 'qrcode'],
    plugins: [{ name: 'pairing-boundaries', setup(api) {
      api.onResolve({ filter: /\.(js|jsx)$/ }, ({ path: imported }) => {
        const key = imported.split('/').at(-1).replace(/\.jsx?$/, '');
        if (mocks[key]) return { path: key, namespace: 'fixture' };
        return undefined;
      });
      api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path: key }) => ({ contents: mocks[key], loader: 'jsx', resolveDir: path.dirname(entry) }));
      if (qrDefault) api.onLoad({ filter: /tunnel-model\.js$/ }, ({ path: file }) => {
        const contents = readFileSync(file, 'utf8');
        assert.ok(contents.includes(DEFAULT_LINE), 'o padrão do QR mora numa linha só de tunnel-model.js');
        return { contents: contents.replace(DEFAULT_LINE, `export const PAIR_QR_DEFAULT = '${qrDefault}';`), loader: 'js' };
      });
    } }],
  });
  const context = vm.createContext({
    module: { exports: {} },
    exports: {},
    require: createRequire(__filename),
    globalThis: undefined,
    window: { dispatchEvent() {} },
    CustomEvent: class CustomEvent { constructor(type) { this.type = type; } },
    fixture: null,
    console,
  });
  context.globalThis = context;
  vm.runInContext(result.outputFiles[0].text, context);
  return { PairingDialog: context.module.exports.default, context };
}

const stoppedSnapshot = () => ({ startup: 'starting', supervisor: 'running', net: null, tor: null });

function tunnelFixture(over = {}) {
  return {
    desktopName: 'Linux de teste',
    snapshot: stoppedSnapshot(),
    lastError: '',
    pairEvent: null,
    beginPair: async () => { throw new Error('não deve pedir QR'); },
    cancelPair: async () => {},
    decidePair: async () => {},
    clearPairEvent() {},
    ...over,
  };
}

function render(PairingDialog, context, tunnel, { tauri = false, os = 'linux' } = {}) {
  const invoked = [];
  context.fixture = { tunnel, tauri, os, invoke(command) { invoked.push(command); return Promise.resolve({ logs: '/home/ana/.local/share/br.com.ordinum.cialai/logs' }); } };
  const markup = renderToStaticMarkup(React.createElement(PairingDialog, { open: true, onClose() {}, onDevices() {} }));
  return { markup, invoked };
}

test('enquanto a rede sobe o diálogo só espera, sem bloco de problema', async () => {
  const { PairingDialog, context } = await load();
  const { markup } = render(PairingDialog, context, tunnelFixture());
  assert.match(markup, /Preparando a conexão…/);
  assert.doesNotMatch(markup, /mac-pair__problem/);
  assert.doesNotMatch(markup, /A conexão não pôde ser preparada/);
  assert.match(markup, /Novo código em/, 'os cronômetros continuam na espera normal');
});

test('net.start que falhou no Rust mostra o motivo real, o app.log e o diagnóstico', async () => {
  const { PairingDialog, context } = await load();
  const reason = 'bundle da página do celular não encontrado em /usr/lib/cialai/resources/mobile';
  const tunnel = tunnelFixture({ snapshot: { startup: 'failed', supervisor: 'idle', net: null, tor: null }, lastError: reason });
  const { markup } = render(PairingDialog, context, tunnel);
  assert.match(markup, /A conexão não pôde ser preparada\./, 'o lugar do QR diz que a rede não vai subir');
  assert.doesNotMatch(markup, /Preparando a conexão…/);
  assert.ok(markup.includes(reason), 'o motivo guardado pela interface aparece como está');
  assert.match(markup, /O motivo completo fica em app\.log, na pasta de registros do Cialai\./, 'sem caminho conhecido a frase aponta a pasta de registros');
  assert.match(markup, /Diagnóstico avançado/, 'botão para o diagnóstico avançado');
  assert.match(markup, /mac-pair__problem/);
  assert.match(markup, /is-expired/, 'o quadro do QR perde o anel de progresso');
  assert.doesNotMatch(markup, /Novo código em/, 'sem cronômetros quando não há código');
  assert.doesNotMatch(markup, /Gerar outro código/, 'gerar outro código não resolve rede caída');
  assert.doesNotMatch(markup, /[()]|–|—/, 'texto visível sem parênteses nem travessão');
});

test('erro guardado pelo sidecar vence o da última chamada', async () => {
  const { PairingDialog, context } = await load();
  const net = {
    state: 'failed', desktop: null,
    direct: { state: 'failed', port: null, candidates: [], mapping: { protocol: 'none' }, stun: { state: 'disabled' } },
    tor: { state: 'disabled', progress: 0, onion: '', published: false, error: '' },
    mdns: { state: 'disabled' }, edge: { state: 'stopped' }, sessions: { direct: 0, tor: 0 },
    error: { code: 'onion_key', message: 'A chave do endereço de reserva não pôde ser lida.' },
  };
  const tunnel = tunnelFixture({ snapshot: { startup: 'started', supervisor: 'running', net, tor: net.tor }, lastError: 'motivo antigo' });
  const { markup } = render(PairingDialog, context, tunnel);
  assert.match(markup, /A chave do endereço de reserva não pôde ser lida\./);
  assert.doesNotMatch(markup, /motivo antigo/);
});

test('supervisor que esgotou os reinícios também expõe o problema', async () => {
  const { PairingDialog, context } = await load();
  const tunnel = tunnelFixture({ snapshot: { startup: 'started', supervisor: 'failed', net: null, tor: null }, lastError: '' });
  const { markup } = render(PairingDialog, context, tunnel);
  assert.match(markup, /A conexão não pôde ser preparada\./);
  assert.match(markup, /Diagnóstico avançado/);
  assert.doesNotMatch(markup, /role="alert"/, 'sem motivo conhecido não há linha vazia de alerta');
});

test('a fonte pede a pasta de registros ao app e leva ao diagnóstico pelo evento das Preferências', () => {
  assert.match(source, /invoke\('app_paths'\)/, 'a pasta do app.log vem do comando que as Preferências já usam');
  assert.match(source, /desktop\.pair\.networkFailedLog', \{ path: logDirectory \}/, 'a frase com caminho recebe a pasta de registros');
  assert.match(source, /onClose\(\);\s*if \(onDiagnostics\) onDiagnostics\(\);\s*else window\.dispatchEvent\(new CustomEvent\('cialai:network-diagnostics'\)\)/, 'fecha o diálogo e abre o diagnóstico avançado');
  assert.match(source, /networkFailed\(tunnel\.snapshot\)/);
  assert.match(source, /networkFailureReason\(tunnel\.snapshot, tunnel\.lastError\)/);
});

// QR em link, decisão 083. Sem efeitos no render estático, o diálogo fica na
// espera da rede: é onde ele já mostra o formato escolhido e a troca. Desde a
// 0.8.0 o padrão é o link; o texto puro é a saída para o app antigo.
test('o padrão do diálogo é o link', () => {
  const model = readFileSync(path.resolve(__dirname, '../../src/desktop/tunnel-model.js'), 'utf8');
  assert.equal(model.split('\n').filter((line) => line.startsWith('export const PAIR_QR_DEFAULT')).join(), DEFAULT_LINE);
});

test('com o padrão text o diálogo abre no texto puro, avisa da câmera e oferece o link', async () => {
  const { PairingDialog, context } = await load({ qrDefault: 'text' });
  const { markup } = render(PairingDialog, context, tunnelFixture());
  assert.match(markup, /data-qr-mode="text"/);
  assert.match(markup, /--pair-qr-size:280px/, 'o QR do texto puro segue com 280 px');
  assert.match(markup, /Abra o Cialai no celular e leia este código pelo leitor do app, não pela câmera do sistema\./, 'a câmera do sistema oferece buscar o texto puro');
  assert.match(markup, /Ler com a câmera do celular/);
  assert.doesNotMatch(markup, /Meu app não reconhece este QR/);
  assert.doesNotMatch(markup, /mac-pair__link-note/, 'a explicação do link só aparece no modo link');
  assert.doesNotMatch(markup, /[()]|–|—/, 'texto visível sem parênteses nem travessão');
});

test('com o padrão link o diálogo abre no link, serve à câmera e ao app e oferece o texto puro', async () => {
  const { PairingDialog, context } = await load();
  const { markup } = render(PairingDialog, context, tunnelFixture());
  assert.match(markup, /data-qr-mode="link"/);
  assert.match(markup, /--pair-qr-size:320px/, 'o QR em link é maior');
  assert.match(markup, /Leia este código com a câmera do celular ou com o leitor do app Cialai\./);
  assert.match(markup, /Precisa do app Cialai 0\.8\.0 ou mais novo\. Sem o app, o celular abre a página que leva à loja\. Depois de instalar, leia o código de novo\./);
  assert.match(markup, /Meu app não reconhece este QR/);
  assert.doesNotMatch(markup, /Ler com a câmera do celular/);
  assert.doesNotMatch(markup, /[()]|–|—/, 'texto visível sem parênteses nem travessão');
});

test('nos dois formatos o endereço do link não vira texto, atributo nem link clicável', async () => {
  for (const qrDefault of [undefined, 'text']) {
    const { PairingDialog, context } = await load({ qrDefault });
    const { markup } = render(PairingDialog, context, tunnelFixture());
    assert.doesNotMatch(markup, /cialai\.com\.br|CIALAI2|href=|<a\b/, `formato ${qrDefault || 'link'}`);
  }
  assert.doesNotMatch(source, /console\.|href/, 'o diálogo não loga nem cria link');
  assert.match(source, /<BrandQr text=\{qrText\} size=\{qrSize\}/, 'o QR desenha o texto do formato escolhido');
  assert.doesNotMatch(source, /from 'qrcode'/, 'a biblioteca do QR só carrega com o desenho da marca');
  assert.match(source, /const qrText = pairQrText\(pair\?\.payload, qrMode\)/, 'o link nasce de cada código, então acompanha o giro');
});

test('sem QR válido não há troca de formato', async () => {
  for (const qrDefault of [undefined, 'text']) {
    const { PairingDialog, context } = await load({ qrDefault });
    const tunnel = tunnelFixture({ snapshot: { startup: 'failed', supervisor: 'idle', net: null, tor: null }, lastError: 'falhou' });
    const { markup } = render(PairingDialog, context, tunnel);
    assert.doesNotMatch(markup, /mac-pair__mode/, `formato ${qrDefault || 'link'}`);
  }
});

test('a escolha do formato vale só com o diálogo aberto', () => {
  assert.match(source, /useState\(PAIR_QR_DEFAULT\)/);
  assert.match(source, /useEffect\(\(\) => \{ if \(!open\) setQrMode\(PAIR_QR_DEFAULT\); \}, \[open\]\)/);
  assert.doesNotMatch(source, /localStorage|applyNetworkPreferences|set_preferences/, 'o formato não vira preferência');
});

test('com a aprovação ligada o diálogo avisa antes da leitura o que vai acontecer', async () => {
  const { PairingDialog, context } = await load();
  const on = render(PairingDialog, context, tunnelFixture({ preferences: { requireApproval: true } })).markup;
  assert.match(on, /Depois da leitura, este computador mostra um código de quatro dígitos\. Confira com o do celular e autorize\./);
  const off = render(PairingDialog, context, tunnelFixture({ preferences: { requireApproval: false } })).markup;
  assert.doesNotMatch(off, /mac-pair__approval-next/);
  assert.match(source, /<p className="mac-pair__approval-hint">\{translate\('desktop\.pair\.confirmCode'\)\}<\/p>/, 'o pedido diz o que conferir antes de autorizar');
});

// Com a aprovação ligada por padrão, o giro de 90 s não pode cancelar o pedido
// que a pessoa está conferindo: `pair.cancel` tiraria o pedido da tela e o
// celular só saberia no prazo de 60 s do sidecar.
test('o pedido de aprovação segura o giro e tira os cronômetros da frente', () => {
  assert.match(source, /if \(!freshWindow && approvalPendingRef\.current\) \{ rotationTimerRef\.current = setTimeout\(\(\) => rotate\(false\), APPROVAL_HOLD_POLL_MS\); return; \}/, 'o giro automático espera');
  assert.match(source, /if \(approvalPendingRef\.current\) \{ rotationTimerRef\.current = setTimeout\(schedule, APPROVAL_HOLD_POLL_MS\); return; \}/, 'o giro depois de Gerar outro código também espera');
  assert.match(source, /useEffect\(\(\) => \{ approvalPendingRef\.current = approvalPending; \}, \[approvalPending\]\)/);
  assert.match(source, /\{blocked \|\| approval \? null : <div className="mac-pair__timers">/);
  assert.match(source, /\{blocked \|\| approval \? null : <p className="mac-pair__timers-hint">/);
});

test('executável do túnel em quarentena no Windows troca o QR pelos passos para restaurar', async () => {
  const { PairingDialog, context } = await load();
  for (const obstacle of ['tunnel_missing', 'tunnel_blocked']) {
    const tunnel = tunnelFixture({ snapshot: { startup: 'failed', supervisor: 'failed', net: null, tor: null, obstacle }, lastError: 'O componente de conexão não foi encontrado.' });
    const { markup } = render(PairingDialog, context, tunnel, { os: 'windows' });
    assert.ok(markup.includes(`data-obstacle="${obstacle}"`));
    assert.match(markup, /role="alert"/);
    assert.match(markup, /O Windows pode ter bloqueado a conexão/);
    assert.match(markup, /cialai-tunnel\.exe/, 'o nome que aparece no Histórico de proteção');
    assert.equal(markup.match(/<li>/g).length, 3, 'três passos');
    assert.match(markup, /Abrir Segurança do Windows/);
    assert.match(markup, /Baixar o instalador/);
    assert.doesNotMatch(markup, /mac-pair__qr|mac-pair__problem|app\.log/, 'sem QR vazio nem bloco genérico por baixo');
    assert.doesNotMatch(markup, /[()]|–|—/, 'texto visível sem parênteses nem travessão');
  }
});

test('nos outros sistemas o aviso manda repor o arquivo, sem falar do Windows', async () => {
  const { PairingDialog, context } = await load();
  const tunnel = tunnelFixture({ snapshot: { startup: 'failed', supervisor: 'failed', net: null, tor: null, obstacle: 'tunnel_missing' } });
  for (const os of ['linux', 'macos']) {
    const { markup } = render(PairingDialog, context, tunnel, { os });
    assert.match(markup, /O componente de conexão do Cialai não abriu/);
    assert.match(markup, /Baixar o instalador/);
    assert.doesNotMatch(markup, /Windows|\.exe|<li>/);
  }
});
