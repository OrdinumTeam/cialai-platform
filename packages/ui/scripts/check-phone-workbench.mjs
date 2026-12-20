// SPDX-License-Identifier: Apache-2.0
// Render the shipping phone screen with inert session data and no PTY or network.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const boundaries = {
  runtime: `export const getSession=()=>fixture.session, getState=()=>({hydrated:fixture.hydrated??true}), orderedSessions=()=>fixture.sessions??[fixture.session], isDemo=()=>fixture.demo, supportsPhoneTerminal=()=>true, describe=()=>({label:'Em execução'});
    export const SESSION_COLORS=[{id:'verde',light:'#1f9d5b',dark:'#3ccf76'}], canMoveSession=()=>true, launchAgentWhenReady=async()=>{}, changeDirectory=async()=>{}, moveSessionBy=()=>{}, renameSession=()=>{}, restart=async()=>{}, setSessionColor=()=>{}, setSessionIcon=()=>{}, setSessionSubtitle=()=>{}, togglePinned=()=>{};
  export const applicationCursorKeys=()=>false, blurTerminal=()=>{}, onTerminalFocus=()=>()=>{}, setInputTransform=()=>()=>{};
  export const activateTerminal=(tag)=>{ (fixture.activated??=[]).push(tag); return true; }, closeTerminal=async()=>true, renameTerminal=()=>true, runningLabel=()=>null, revealTerminal=()=>true, openTerminal=()=>null, reopenClosedTerminal=()=>null;
  export const bracketedPaste=()=>true, closeSession=async()=>{}, fitAndResize=()=>{}, focusTerminal=()=>{}, hostTerminal=()=>{}, hydrate=async()=>{}, insertText=()=>{}, openSession=()=>{}, pasteText=()=>false, releaseTerminal=()=>{}, reopen=()=>{}, requestTerminalControl=async()=>{}, scrollToBottom=()=>{}, selectSession=()=>{}, sendKey=()=>false, submitText=async()=>true, subscribe=()=>()=>{}, terminalAttaching=()=>false, terminalHasFocus=()=>false, viewMounted=()=>{}, watchTail=()=>()=>{};`,
  native: `export const hasBridge=()=>true, NATIVE_ONLY_MESSAGE='', invoke=async()=>[];`,
  AgentProfiles: `export default ()=>null;`,
  'phone-navigation': `export const initialPhoneRoute=()=>({pane:'terminal',sessionId:'fixture',path:null}), phoneRoute=state=>state, phoneRouteStorage=()=>null, readPhoneRoute=()=>fixture.route??({pane:'terminal',sessionId:'fixture',path:null}), writePhoneRoute=()=>{};`,
  hooks: `export const useRuntimeEvents=()=>{};`,
  ui: `export const useToast=()=>()=>{}; export const AppModal=()=>null; export const SearchInput=()=>null; export const SegmentedControl=()=>null;`,
  NewSessionFlow: `export default ()=>null;`,
  DirectoryBrowser: `export default ()=>null;`,
  files: `export const baseName=path=>String(path).split('/').at(-1);`,
  // O menu de acoes e o dialogo de nome sobem o MUI, que exige um tema; os
  // dois tem gate proprio.
  PhoneSessionMenu: `export default ()=>null;`,
  dialogs: `export const NameDialog=()=>null; export const Sheet=()=>null;`,
  PhoneSessionCard: `export default ()=>null; export const PhoneSessionSkeleton=()=>null;`,
  PhoneFiles: `export default ()=>null;`,
  // A folha do QR do Broto tem gate proprio, em check-broto-qr.mjs.
  PhoneBrotoPairing: `export default ()=>null;`,
  // As folhas das abas sobem o MUI; o gate delas fica em check-phone-tabs.mjs.
  PhoneTabSheets: `export const PhoneNewTabSheet=()=>null, PhoneTabActionsSheet=()=>null, PhoneSettingsSheet=()=>null;`,
};
const bundle = await build({ entryPoints:['src/terminals/ui/PhoneWorkbench.jsx'], bundle:true, write:false, format:'cjs', external:['react','react-dom','lucide-react'], plugins:[{
  name:'phone-workbench-boundaries', setup(api) {
    api.onResolve({filter:/\.svg\?raw$/}, ({path}) => ({path,namespace:'glyph'}));
    api.onLoad({filter:/.*/,namespace:'glyph'}, () => ({contents:'export default "<svg></svg>";',loader:'js'}));
    api.onResolve({filter:/\.(js|jsx)$/}, ({path}) => { const key=path.split('/').at(-1).replace(/\.jsx?$/,''); if(boundaries[key]) return {path:key,namespace:'fixture'}; });
    api.onLoad({filter:/.*/,namespace:'fixture'}, ({path}) => ({contents:boundaries[path],loader:'js'}));
  },
}] });
// `favorites` grava a escolha de teclas da barra que as versões anteriores permitiam.
function render({owned=false,demo=false,status='running',list=false,files=false,hydrated=true,sessions,color=null,icon=null,favorites}={}) {
  const fixture={demo,hydrated,sessions,route:list?{pane:'list',sessionId:null,path:null}:files?{pane:'files',sessionId:'fixture',path:null}:undefined,session:{id:'fixture',name:'Projeto',status,viewport:{owned},color,icon}};
  const stored=favorites?{window:{localStorage:{getItem:()=>JSON.stringify({version:2,favorites}),setItem(){}}}}:{};
  const context=vm.createContext({fixture,module:{exports:{}},exports:{},require:createRequire(import.meta.url),...stored});
  vm.runInContext(bundle.outputFiles[0].text,context);
  return renderToStaticMarkup(React.createElement(context.module.exports.default));
}
// O ícone como o mapa central o desenha, para comparar com o que a barra mostra.
const iconBundle = await build({ entryPoints:['src/terminals/ui/PhoneKeyIcons.jsx'], bundle:true, write:false, format:'cjs', external:['react','lucide-react'] });
const iconContext=vm.createContext({module:{exports:{}},exports:{},require:createRequire(import.meta.url)});
vm.runInContext(iconBundle.outputFiles[0].text,iconContext);
const keyIcon=(id)=>renderToStaticMarkup(React.createElement(iconContext.module.exports.KeyIcon,{id}));
const barOf=(html)=>html.match(/<div class="phone-keybar"[\s\S]*?<\/div>/)?.[0]||'';
const barButtons=(bar)=>[...bar.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)].map(match=>({label:match[1],inner:match[2]}));
test('phone without ownership hides the mounted renderer and explains how to take control',()=>{
  const html=render();
  assert.match(html,/phone-terminal__host[^>]*aria-hidden="true"/);
  assert.match(html,/terminal está em outro dispositivo/);
  assert.match(html,/Ajustar à tela e assumir controle/);
  assert.match(html,/disabled=""[^>]*aria-label="Esc"/);
});
test('owned phone terminal and demo keep the renderer visible without the ownership notice',()=>{
  for(const options of [{owned:true},{demo:true}]) {
    const html=render(options);
    assert.match(html,/phone-terminal__host[^>]*aria-hidden="false"/);
    assert.doesNotMatch(html,/terminal está em outro dispositivo/);
    assert.doesNotMatch(html,/Ajustar à tela e assumir controle/);
  }
});
test('exited and failed phone sessions show read-only history with all terminal keys disabled',()=>{
  for(const status of ['exited','error']) {
    const html=render({status});
    assert.match(html,/phone-terminal__host[^>]*aria-hidden="false"/);
    assert.doesNotMatch(html,/terminal está em outro dispositivo|Ajustar à tela e assumir controle/);
    for(const key of ['Enter','Esc','Ctrl C, interromper','Comandos rápidos','Escrever texto para o terminal']) assert.ok(html.includes(`disabled="" aria-label="${key}"`),`tecla habilitada: ${key}`);
  }
});

test('a barra do terminal traz sete botoes fixos so com icone: Conversa, Esc, Colar, teclado especial, comandos rapidos, Interromper e Enter',()=>{
  const html=render({owned:true});
  const bar=barOf(html);
  assert.ok(bar,'a barra aparece com o terminal aberto');
  assert.match(bar,/^<div class="phone-keybar" role="toolbar" aria-label="Teclas do terminal">/);
  // Sete botoes, nesta ordem, cada um com o nome para o leitor de tela e o icone do mapa central.
  const expected=[['Escrever texto para o terminal','compose'],['Esc','Escape'],['Colar no computador, Ctrl V','CtrlV'],['Abrir o teclado especial','keys'],['Comandos rápidos','quick'],['Ctrl C, interromper','CtrlC'],['Enter','Enter']];
  assert.deepEqual(barButtons(bar),expected.map(([label,id])=>({label,inner:keyIcon(id)})));
  const drawn=(label)=>barButtons(bar).find(button=>button.label===label).inner.match(/class="lucide ([^"]+)"/)[1];
  assert.deepEqual(expected.map(([label])=>drawn(label)),['lucide-message-square-text','lucide-escape-key','lucide-clipboard','lucide-square-terminal','lucide-zap','lucide-square','lucide-corner-down-left']);
  // Tamanho e traco iguais nos sete.
  assert.ok(barButtons(bar).every(button=>/width="22" height="22"/.test(button.inner)&&/stroke-width="2"/.test(button.inner)&&/aria-hidden="true"/.test(button.inner)));
  // Fundo de cada um pela classe: Conversa neutra, Interromper vermelho e Enter no tom da sessao.
  const classes=[...bar.matchAll(/<button[^>]*class="([^"]+)"/g)].map(match=>match[1]);
  assert.deepEqual(classes,['phone-keybar__compose','phone-keybar__key','phone-keybar__key','phone-keybar__keys','phone-keybar__more','phone-keybar__key phone-keybar__interrupt','phone-keybar__key phone-keybar__enter']);
  // O botao do teclado do aparelho saiu da barra, e nada nela lembra desfazer, copiar ou o aviao de papel.
  assert.doesNotMatch(bar,/phone-keybar__native|phone-keybar__send|Teclado do aparelho|lucide-(keyboard|undo|undo-2|rotate-ccw|copy|send|ellipsis|chevron-up)"/);
  assert.match(bar,/phone-keybar__keys[^>]*aria-expanded="false"/);
  // O balao da dica so existe durante o gesto.
  assert.doesNotMatch(html,/phone-keybar__hint|role="tooltip"/);
  // O balao flutuante saiu: a caixa de texto abre pelo primeiro botao da barra.
  assert.doesNotMatch(html,/phone-terminal__compose/);
  // O teclado especial, os comandos e a caixa so aparecem depois do toque.
  assert.doesNotMatch(html,/phone-keys__tabs|phone-quick|phone-composer__area/);
  // A fileira antiga de nove teclas pequenas nao volta.
  assert.doesNotMatch(html,/phone-terminal__keys|aria-label="Ctrl D"/);
});
test('a escolha antiga de teclas da barra nao muda mais a ordem fixa',()=>{
  const fixed=barButtons(barOf(render({owned:true}))).map(button=>button.label);
  for(const favorites of [['CtrlD','Home','Paste','Tab'],[]]) {
    assert.deepEqual(barButtons(barOf(render({owned:true,favorites}))).map(button=>button.label),fixed);
  }
});
test('sem terminal interativo a barra continua na tela, com as teclas desabilitadas',()=>{
  for(const options of [{},{status:'exited'},{status:'error'}]) {
    const html=render(options);
    const compose=html.match(/<button[^>]*phone-keybar__compose[^>]*>/)?.[0];
    assert.ok(compose,'o botao da conversa nao pode sumir');
    assert.ok(compose.includes('disabled=""'),'sem sessao viva nada e escrito');
    assert.doesNotMatch(html.match(/<button[^>]*phone-keybar__keys[^>]*>/)?.[0]||'',/disabled/,'o teclado especial abre mesmo assim, para consultar');
  }
});

test('o cabecalho do terminal aberto abre o mesmo menu de acoes, no lugar do icone solto de energia',()=>{
  const html=render({owned:true});
  assert.match(html,/aria-label="Ações de Projeto"/);
  assert.doesNotMatch(html,/aria-label="Encerrar sessão"/,'o botao de energia sai do cabecalho e vira item do menu');
  assert.match(html,/aria-label="Arquivos da sessão"/,'o botao de arquivos continua');
});

test('a lista mostra esqueletos enquanto as sessoes chegam e o botao Nova sessao preso ao rodape',()=>{
  const loading=render({list:true,hydrated:false});
  assert.equal(loading.match(/phone-session--skeleton/g)?.length ?? 0, 0, 'o esqueleto vem do card, trocado por nulo aqui');
  assert.match(loading,/aria-busy="true"/);
  assert.match(loading,/Carregando sessões/);
  assert.match(loading,/phone-terminal__quick-button[^>]*>.*Nova sessão/);
  const ready=render({list:true});
  assert.doesNotMatch(ready,/aria-busy/);
  assert.match(ready,/aria-label="Sessões de terminal, 1 sessão"/);
  assert.match(ready,/<h1[^>]*>Terminais<\/h1>/);
  assert.doesNotMatch(ready,/<h1[^>]*>Terminais<\/h1>(<\/div>)?<span/,'a contagem sai do cabecalho');
});
test('sem sessoes a lista convida a abrir uma pasta',()=>{
  const html=render({list:true,sessions:[]});
  assert.match(html,/Nenhuma sessão aberta|phone-terminal__empty/);
});

test('a pagina avisa a casca qual painel esta na tela, com a previa contando como arquivos',async()=>{
  const source=await readFile('src/terminals/ui/PhoneWorkbench.jsx','utf8');
  assert.match(source,/import \{[^}]*\bpostView\b[^}]*\} from '\.\.\/\.\.\/lib\/shell\.js'/);
  assert.match(source,/postView\(pane === 'list' \? 'list' : pane === 'terminal' \? 'terminal' : 'files'\)/);
  assert.match(source,/postView\(pane === 'list'/);
});

test('com a sessao aberta, cabecalho e painel ficam no tom dela, e a lista no rosa',()=>{
  const plain=render({owned:true});
  const body=plain.match(/<div class="phone-terminal__body[^"]*"[^>]*>/)?.[0]||'';
  assert.match(body,/class="phone-terminal__body session-scope"/);
  // Sem cor, o tom resolvido e o rosa do Cialai, nunca vazio.
  assert.match(body,/--session-accent-light:#E23B84/);
  assert.match(body,/--session-on-accent-light:#FFFFFF/);
  const blue=render({owned:true,color:'azul'}).match(/<div class="phone-terminal__body[^"]*"[^>]*>/)?.[0]||'';
  assert.match(blue,/--session-accent-light:#1A4FA0/);
  // O embrulho envolve o cabecalho e a barra de teclas.
  const inside=plain.slice(plain.indexOf('phone-terminal__body'));
  assert.ok(inside.indexOf('phone-terminal__toolbar')>0 && inside.indexOf('phone-keybar')>0);
  const list=render({list:true});
  assert.match(list,/<div class="phone-terminal__body">/,'a lista nao leva tom de sessao');
  assert.doesNotMatch(list,/session-scope|--session-accent/);
});
test('o icone da sessao vem antes do titulo do terminal aberto',()=>{
  const html=render({owned:true,icon:'globe'});
  assert.match(html,/<div class="phone-terminal__title"><span class="session-icon session-icon--custom phone-terminal__icon"[^>]*>[\s\S]*?<\/span><h1[^>]*>Projeto<\/h1><\/div>/);
  const fallback=render({owned:true});
  assert.match(fallback,/phone-terminal__title"><span class="session-icon session-icon--default phone-terminal__icon"/);
  const list=render({list:true});
  assert.doesNotMatch(list,/session-icon/,'a lista nao tem icone de sessao no titulo');
  // Nos arquivos o nome da sessao vai no subtitulo, com o icone na frente, e o tom continua.
  const files=render({files:true,icon:'globe',color:'azul'});
  assert.match(files,/phone-terminal__body session-scope" style="--session-accent-light:#1A4FA0;/);
  assert.match(files,/<span><span class="session-icon session-icon--custom phone-terminal__icon"[^>]*>[\s\S]*?<\/span>Projeto<\/span>/);
});
test('botoes do cabecalho e a barra de teclas usam o tom da sessao',async()=>{
  const css=await readFile('src/views/Terminais.css','utf8');
  assert.match(css,/\[data-form-factor="phone"\] \.phone-terminal__body \{ display: contents; \}/);
  assert.match(css,/\[data-form-factor="phone"\] \.session-scope \.phone-terminal__toolbar \.mac-tool \{ background: var\(--session-accent-light\); color: var\(--session-on-accent-light\); \}/);
  assert.match(css,/\.session-scope \.phone-terminal__toolbar \.mac-tool:not\(:disabled\):active \{ background: color-mix\(in srgb, var\(--session-accent-light\)/);
  const rule=(selector)=>css.split('\n').find(line=>line.startsWith(`[data-form-factor="phone"] ${selector} {`))||'';
  assert.equal(rule('.phone-keybar__native'),'','o botao do teclado do aparelho saiu da barra');
  // Os botoes repartem a largura, e a area de toque de cada um vai ate o meio do vao.
  assert.match(rule('.phone-keybar button'),/position: relative; display: inline-flex; flex: 1 1 0;[^}]*min-height: 48px;/);
  assert.match(rule('.phone-keybar button::after'),/content: ""; position: absolute; inset: 0 -3px;/);
  assert.match(rule('.phone-keybar button:not(:disabled):active'),/transform: scale/);
  // Enter e o modificador armado no tom da sessao, sem cor fixa; Interromper no vermelho do tema.
  assert.match(css,/\[data-form-factor="phone"\] \.phone-keybar button\.phone-keybar__keys\.is-armed,\n\[data-form-factor="phone"\] \.phone-keybar button\.phone-keybar__enter \{ background: var\(--session-accent, var\(--phone-primary\)\); color: var\(--session-on-accent, var\(--phone-on-primary\)\); \}/);
  assert.match(rule('.phone-keybar button.phone-keybar__interrupt'),/background: var\(--phone-danger\); color: #FFFFFF;/);
  assert.equal(rule('.phone-keybar__send'),'','a Conversa fica no fundo neutro');
  assert.doesNotMatch(css,/phone-keybar__(compose|enter)[^{]*\{[^}]*#[0-9A-Fa-f]{6}/,'nenhum azul ou rosa fixo na barra');
  // O balao da dica fica preso na tela e nao recebe toque.
  assert.match(rule('.phone-keybar__hint'),/position: fixed;[^}]*max-width: calc\(100vw - 16px\);[^}]*pointer-events: none;/);
  // O icone do cabecalho e solto, no texto do tom.
  assert.match(css,/\[data-form-factor="phone"\] \.phone-terminal__heading \.session-icon \{ display: inline-flex; margin: 0; color: var\(--session-accent-text\); \}/);
  // As barras do indicador no subtitulo voltam a aparecer.
  assert.match(css,/span\.terminais-activity\.phone-terminal__activity \{ width: 11px; height: 10px; gap: 2px;/);
});

// ── abas da sessão ──────────────────────────────────────────────────────
// A tela da sessão com várias abas. O `createElement` do React embrulhado
// guarda as pílulas e as props do terminal, para o toque e o deslizar rodarem
// sem DOM.
function renderTabs({ terminals, active, deviceId, list = false } = {}) {
  const captured = { tabs: [], terminal: null, buttons: [] };
  const patched = { ...React, createElement(type, props, ...children) {
    if (type === 'button' && props?.role === 'tab') captured.tabs.push(props);
    else if (type === 'button' && props) captured.buttons.push(props);
    if (typeof type === 'function' && type.name === 'PhoneTerminal') captured.terminal = props;
    return React.createElement(type, props, ...children);
  } };
  const session = { id: 'fixture', name: 'Projeto', cwd: '/home/ana/projeto', status: 'running', viewport: { owned: true }, deviceId };
  if (terminals) Object.assign(session, { terminals: terminals.map((id) => ({ id, sessionId: 'fixture', status: 'running', viewport: { owned: true }, title: id === 'fixture' ? '' : `Aba ${id}`, customTitle: id !== 'fixture' })), activeTerminalId: active || terminals[0] });
  const fixture = { demo: false, hydrated: true, session, activated: [], route: list ? { pane: 'list', sessionId: null, path: null } : undefined };
  const base = createRequire(import.meta.url);
  const context = vm.createContext({ fixture, module: { exports: {} }, exports: {}, require: (name) => (name === 'react' ? patched : base(name)) });
  vm.runInContext(bundle.outputFiles[0].text, context);
  const html = renderToStaticMarkup(React.createElement(context.module.exports.default));
  return { html, captured, fixture };
}

test('a tela da sessão mostra as abas em pílulas acima do terminal, com o mais e a legenda', () => {
  const { html, captured } = renderTabs({ terminals: ['fixture', 't_2', 't_3'], active: 't_2' });
  assert.match(html, /<div class="phone-tabs__list" role="tablist" aria-label="Abas de Projeto">/);
  assert.deepEqual(captured.tabs.map((props) => [props['data-terminal-id'], props['aria-selected']]), [['fixture', false], ['t_2', true], ['t_3', false]]);
  assert.match(html, /class="phone-tab phone-tab--idle is-active"[^>]*>[\s\S]*?Aba t_2/);
  assert.match(html, /phone-tabs__add" aria-label="Nova aba"/);
  assert.ok(html.indexOf('phone-tabs') < html.indexOf('phone-terminal__scroll'), 'as pílulas vêm antes do terminal');
  assert.match(html, /<p class="phone-tabs__caption" aria-hidden="true">Aba 2 de 3, deslize para trocar<\/p>/);
  assert.equal(captured.terminal.terminal.id, 't_2', 'o terminal à vista é o da aba ativa');
});

test('a sessão de um terminal mostra a pílula dele e o mais, sem legenda; a de um Broto não tem abas', () => {
  const single = renderTabs().html;
  assert.equal((single.match(/role="tab"/g) || []).length, 1);
  assert.match(single, /phone-tabs__add/);
  assert.doesNotMatch(single, /phone-tabs__caption/);
  const broto = renderTabs({ deviceId: 'broto-1' }).html;
  assert.doesNotMatch(broto, /phone-tabs/);
});

test('tocar a pílula e deslizar o terminal trocam de aba, com volta nas pontas', () => {
  const { captured, fixture } = renderTabs({ terminals: ['fixture', 't_2', 't_3'], active: 't_3' });
  captured.tabs[0].onClick();
  assert.deepEqual([...fixture.activated], ['fixture']);
  captured.terminal.onSwipe(1);
  captured.terminal.onSwipe(-1);
  assert.deepEqual([...fixture.activated], ['fixture', 'fixture', 't_2'], 'da última aba, a seguinte é a primeira');
  const single = renderTabs();
  single.captured.terminal.onSwipe(1);
  assert.deepEqual([...single.fixture.activated], [], 'uma aba só não troca');
});

test('o terminal do celular usa a tag como key e escuta o deslizar do runtime', () => {
  const source = readFileSync(new URL('../src/terminals/ui/PhoneWorkbench.jsx', import.meta.url), 'utf8');
  assert.match(source, /<PhoneTerminal key=\{selectedTerminal\.id\}/);
  assert.match(source, /addEventListener\(TERMINAL_SWIPE_EVENT, handle\)/);
  assert.match(source, /removeEventListener\(TERMINAL_SWIPE_EVENT, handle\)/);
  const runtime = readFileSync(new URL('../src/terminals/runtime.js', import.meta.url), 'utf8');
  assert.match(runtime, /onSwipe: isPhone\(\) \? \(direction\) => element\.dispatchEvent\(new CustomEvent\(TERMINAL_SWIPE_EVENT, \{ bubbles: true, detail: \{ direction \} \}\)\) : null/);
  assert.match(runtime, /scroll\.move\(touch\.clientY, performance\.now\(\), touch\.clientX\)/);
});

test('a lista abre as preferências da página pela engrenagem', () => {
  const { html } = renderTabs({ list: true });
  assert.match(html, /aria-label="Preferências" title="Preferências"/);
});

// As folhas das abas, com o Sheet trocado por um embrulho simples.
const sheetMocks = {
  runtime: `export const isDemo=()=>fixture.demo, openTerminal=(id,options)=>{ fixture.opened.push(options===undefined?[id]:[id,options]); return 't_new'; }, reopenClosedTerminal=(id)=>{ fixture.reopened.push(id); return 't_old'; }, describe=()=>({label:'Em execução'}), subscribe=()=>()=>{};`,
  native: `export const hasBridge=()=>true, invoke=async()=>[];`,
  dialogs: `import React from 'react'; export const Sheet=({open,title,children,actions})=>open?React.createElement('section',{'data-title':title},children,actions):null;`,
  AgentProfiles: `export const AGENTS=['claude','codex']; export function groupProfiles(list){ return AGENTS.map((id)=>({id,profiles:(list||[]).filter((p)=>p.agent===id)})).filter((g)=>g.profiles.length); }`,
  files: `export const shortPath=(p)=>p;`,
};
const sheetBundle = await build({ entryPoints:['src/terminals/ui/PhoneTabSheets.jsx'], bundle:true, write:false, format:'cjs', external:['react','react-dom','lucide-react'], plugins:[{
  name:'phone-tab-sheets', setup(api) {
    api.onResolve({filter:/\.svg\?raw$/}, ({path}) => ({path,namespace:'glyph'}));
    api.onLoad({filter:/.*/,namespace:'glyph'}, () => ({contents:'export default "<svg></svg>";',loader:'js'}));
    api.onResolve({filter:/\.(js|jsx)$/}, ({path}) => { const key=path.split('/').at(-1).replace(/\.jsx?$/,''); if(sheetMocks[key]) return {path:key,namespace:'fixture'}; });
    api.onLoad({filter:/.*/,namespace:'fixture'}, ({path}) => ({contents:sheetMocks[path],loader:'js',resolveDir:process.cwd()}));
  },
}] });
function sheets({ demo = false } = {}) {
  const fixture = { demo, opened: [], reopened: [], stored: [] };
  const inputs = [];
  const buttons = [];
  const patched = { ...React, createElement(type, props, ...children) {
    if (type === 'input' && props) inputs.push(props);
    if (type === 'button' && props) buttons.push({ props, children });
    return React.createElement(type, props, ...children);
  } };
  const base = createRequire(import.meta.url);
  const context = vm.createContext({ fixture, module: { exports: {} }, exports: {}, console,
    require: (name) => (name === 'react' ? patched : base(name)),
    localStorage: { getItem: () => null, setItem: (key, value) => fixture.stored.push([key, value]) },
    document: { documentElement: { lang: 'pt-BR', dataset: {} } } });
  vm.runInContext(sheetBundle.outputFiles[0].text, context);
  const draw = (element) => { inputs.length = 0; buttons.length = 0; return renderToStaticMarkup(element); };
  return { exports: context.module.exports, fixture, inputs, buttons, draw };
}

test('o som de aviso da página nasce desligado e o interruptor grava a escolha do aparelho', () => {
  const { exports, fixture, inputs, draw } = sheets();
  const html = draw(React.createElement(exports.PhoneSettingsSheet, { open: true, onClose() {} }));
  assert.match(html, /data-title="Preferências"/);
  assert.match(html, /Som quando um terminal terminar/);
  assert.match(html, /No Android, sai no volume de mídia/);
  const [toggle] = inputs;
  assert.equal(toggle.role, 'switch');
  assert.equal(toggle.checked, false, 'nasce desligado');
  toggle.onChange({ target: { checked: true } });
  const [key, value] = fixture.stored.at(-1);
  assert.equal(key, 'cialai_terminals_layout');
  assert.equal(JSON.parse(value).alertSound, true);
  draw(React.createElement(exports.PhoneSettingsSheet, { open: true, onClose() {} }));
  assert.equal(inputs[0].checked, true);
});

test('a aba nova abre na mesma sessão com o agente na conta ativa, ou o terminal sem agente', () => {
  const { exports, fixture } = sheets();
  const session = { id: 'fixture', name: 'Projeto' };
  const profiles = [{ id: 'codex-a', agent: 'codex' }, { id: 'codex-b', agent: 'codex', active: true }, { id: 'claude', agent: 'claude' }];
  assert.equal(exports.openTab(session, 'codex', profiles), 't_new');
  assert.equal(exports.openTab(session, 'claude', profiles), 't_new');
  assert.equal(exports.openTab(session, 'shell', profiles), 't_new');
  assert.equal(exports.openTab(session, 'codex', []), null, 'sem conta não abre');
  assert.deepEqual(JSON.parse(JSON.stringify(fixture.opened)), [['fixture', { agent: 'codex', profile: 'codex-b' }], ['fixture', { agent: 'claude', profile: 'claude' }], ['fixture']]);
  const demo = sheets({ demo: true });
  demo.exports.openTab(session, 'claude', []);
  assert.deepEqual(JSON.parse(JSON.stringify(demo.fixture.opened)), [['fixture', { agent: 'claude' }]], 'a demonstração abre o agente sem conta');
});

test('a folha de aba nova oferece Claude Code, Codex e terminal, e reabrir quando há aba fechada', () => {
  const { exports, fixture, buttons, draw } = sheets({ demo: true });
  const closed = draw(React.createElement(exports.PhoneNewTabSheet, { session: { id: 'fixture', name: 'Projeto', cwd: '/p', closedTerminals: [{ id: 't_x' }] }, onClose() {} }));
  assert.match(closed, /data-title="Nova aba em Projeto"/);
  assert.ok(closed.indexOf('Claude Code') < closed.indexOf('Codex') && closed.indexOf('Codex') < closed.indexOf('Terminal padrão'));
  assert.match(closed, /Reabrir aba fechada/);
  const reopen = buttons.find((entry) => JSON.stringify(entry.children).includes('Reabrir'));
  reopen.props.onClick();
  assert.deepEqual([...fixture.reopened], ['fixture']);
  const fresh = draw(React.createElement(exports.PhoneNewTabSheet, { session: { id: 'fixture', name: 'Projeto', cwd: '/p', closedTerminals: [] }, onClose() {} }));
  assert.doesNotMatch(fresh, /Reabrir aba fechada/);
  assert.equal(draw(React.createElement(exports.PhoneNewTabSheet, { session: null, onClose() {} })), '');
});

test('segurar a pílula abre renomear e fechar daquela aba', () => {
  const { exports, buttons, draw } = sheets();
  const terminal = { id: 't_2', sessionId: 'fixture', status: 'running', title: 'Revisão', customTitle: true };
  const calls = [];
  const html = draw(React.createElement(exports.PhoneTabActionsSheet, { session: { id: 'fixture', name: 'Projeto', cwd: '/p' }, terminal, onClose() {}, onRename: (t) => calls.push(['rename', t.id]), onCloseTab: (t) => calls.push(['close', t.id]) }));
  assert.match(html, /data-title="Revisão"/);
  assert.match(html, /Renomear aba[\s\S]*Fechar aba/);
  assert.match(html, /phone-menu__item is-danger/);
  for (const entry of buttons.filter((item) => item.props.role === 'menuitem')) entry.props.onClick();
  assert.deepEqual(calls, [['rename', 't_2'], ['close', 't_2']]);
});
