// SPDX-License-Identifier: Apache-2.0
// Runs the real Cialai runtime with in-memory PTY and renderer boundaries.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { windowsPty } from '../src/terminals/pty-compat.js';
import { terminalState } from '../src/terminals/session-terminals.js';

const mocks = {
  native: `export const isTauri = () => fixture.desktop; export const hasBridge = () => true;
    export const NATIVE_ONLY_MESSAGE = 'macOS'; export const invoke = (cmd,args) => fixture.invoke(cmd,args);
    export const listen = async (event,handler) => {fixture.listeners.set(event,handler); return () => fixture.listeners.delete(event);}; export const createChannel = async (onmessage) => ({onmessage});
    export const chooseDirectory = async () => null;`,
  renderer: `const off = () => ({dispose(){}}); export class Terminal {
    constructor(options) { this.options=options; this.cols=options.cols; this.rows=options.rows;
      this.osc={}; this.parser={registerOscHandler:(code,handler)=>{this.osc[code]=handler;return {dispose(){}};}}; this.buffer={active:{}}; }
    onData=off; onBinary=off; onTitleChange(handler){this.titleHandler=handler;return {dispose(){}};} onBell(handler){this.bell=handler;return {dispose(){}};} onResize(handler){this.resizeHandler=handler;return {dispose(){}};}
    open(parent) { this.element={isConnected:true,parentElement:parent,addEventListener(){},removeEventListener(){}}; }
    loadAddon(addon){addon.term=this;} registerLinkProvider(){return off();} attachCustomKeyEventHandler(){} write(data, done){fixture.output.push(...data);if (done && fixture.deferWrites) fixture.deferWrites.push(done); else done?.();} resize(cols,rows){this.cols=cols;this.rows=rows;this.resizeHandler?.({cols,rows});}
    reset(){fixture.output=[];} focus(){} blur(){} dispose(){} refresh(){fixture.refreshed=(fixture.refreshed||0)+1;} scrollToBottom(){} onRender(){return {dispose(){}};}
  } export class FitAddon {fit(){const size=fixture.fitSize||{cols:45,rows:28};this.term.resize(size.cols,size.rows);} proposeDimensions(){return {...(fixture.fitSize||{cols:45,rows:28})};}} export class SearchAddon {} export class WebglAddon {constructor(){this._renderer={_gl:{getExtension:(name)=>name==='WEBGL_lose_context'?{loseContext(){fixture.contextsLost=(fixture.contextsLost||0)+1;}}:{UNMASKED_RENDERER_WEBGL:37446},getParameter:()=>fixture.glRenderer||'Apple M2'}};} onContextLoss(handler){fixture.webglLoss=handler;} dispose(){fixture.webglDisposed=(fixture.webglDisposed||0)+1;}} export class WebLinksAddon {}`,
  downloads: 'export const openExternal = async () => {};',
  theme: 'export const buildTheme = () => ({}); export const terminalFont = () => "mono"; export const watchTheme = () => () => {}; export const watchTerminalTheme = () => () => {};',
  files: 'export const baseName = p => p.split("/").at(-1); export const fs = {}; export const isInside=()=>false; export const shellQuote=p=>p; export const fmtElapsed=ms=>`${Math.floor((ms||0)/1000)} s`; export const fmtCpu=v=>v==null?null:`${Math.round(v*10)/10}%`; export const fmtMemory=b=>`${Math.round((b||0)/1048576)} MB`;',
  layout: 'export const getLayout = () => ({fontSize:13}); export const subscribeLayout = () => () => {};',
  remote: 'export const state = () => fixture.remoteState; export const subscribeState = handler => {fixture.remoteListener=handler; return () => {};};',
  shell: 'export const isPhone = () => !fixture.desktop; export const onShellLock = () => () => {}; export const isMobileShell = () => false;',
  // O som de aviso fica de fora: os testes leem o que o runtime pediu.
  'alert-sound': 'export const notifyTerminalEvent = (event) => { fixture.alerts.push(event); return Promise.resolve(null); }; export const stopAlertSoundFor = (id) => { fixture.stopped = [...(fixture.stopped || []), id]; };',
};
const bundle = (entry) => build({
  entryPoints: [entry], bundle: true, write: false, format: 'iife', globalName: 'runtime',
  plugins: [{ name: 'runtime-boundaries', setup(api) {
    api.onResolve({ filter: /./ }, ({ path }) => {
      if (path.startsWith('@xterm/')) return { path: 'renderer', namespace: 'fixture' };
      const key = path.split('/').at(-1)?.replace(/\.js$/, '');
      if (mocks[key]) return { path: key, namespace: 'fixture' };
    });
    api.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: mocks[path], loader: 'js' }));
  } }],
});

const output = await bundle('src/terminals/runtime.js');

function scenario({ saved = [], alive = [], desktop = true, storageEntries } = {}) {
  let clock = 0; let timerId = 0; const windowListeners = {};
  const timers = new Map();
  const storageKey = desktop ? 'cialai_terminals' : 'cialai_terminals_phone';
  const initialStore = JSON.stringify({version:2, sessions:saved, selectedId:saved[0]?.id, recent:[]});
  const storage = new Map(storageEntries || [[storageKey, initialStore]]);
  const fixture = { desktop, remoteState: {status:'connected',features:['terminal-mobile-v1']}, alive: [...alive], calls: [], alerts: [], listeners: new Map(), output: [], async invoke(cmd, args) {
    this.calls.push({cmd,args});
    if (cmd === 'pty_list') return this.alive.map(item => ({...item}));
    if (cmd === 'pty_attach') { const info=this.alive.find(item=>item.id===args.id); if (!info) throw new Error('exited'); return {...info}; }
    if (cmd === 'pty_kill') { this.alive=this.alive.filter(item=>item.id!==args.id); return; }
    if (cmd === 'pty_presentation') {
      // O Rust atribui a revisao e devolve; o cliente nunca a escolhe.
      const info = this.alive.find(item => item.id === args.id);
      const revision = ((info?.presentation?.revision) || 0) + 1;
      if (info) info.presentation = {...args.presentation, revision};
      return revision;
    }
    if (cmd === 'pty_spawn') { const id = Math.max(0,...this.alive.map(item=>item.id))+1; const info={id,pid:1000+id,tag:args.tag,cwd:args.cwd,cols:120,rows:32,...(args.session?{session:args.session}:{}),view:{id,cols:120,rows:32,owner:'local',leaseId:1,revision:1}}; this.alive.push(info); return {...info}; }
    if (cmd === 'pty_view_claim' || cmd === 'pty_view_renew') { const info=this.alive.find(item=>item.id===args.id); if (!info) throw new Error('exited'); info.view={id:args.id,cols:args.cols,rows:args.rows,owner:'remote',leaseId:cmd==='pty_view_claim' ? (info.view?.leaseId||0)+1 : args.leaseId,revision:(info.view?.revision||0)+1}; return {...info.view}; }
    if (cmd === 'pty_view_release') return;
    // Como o Rust: o resize muda a medida do PTY e a da vista, sem nova revisao.
    if (cmd === 'pty_resize') { const info=this.alive.find(item=>item.id===args.id); if (info) { info.cols=args.cols; info.rows=args.rows; if (info.view) info.view={...info.view,cols:args.cols,rows:args.rows}; } return; }
    if (cmd === 'pty_metrics') return this.metrics || [];
    if (cmd === 'ai_usage') return [];
    if (cmd === 'agent_profiles') return this.accounts || [];
    if (cmd === 'pty_saved') return this.saved?.[args.tag] ?? null;
    if (cmd === 'pty_saved_history') return new Uint8Array(this.history?.[args.tag] || []).buffer;
    if (cmd === 'pty_resume_agent') return {status:args.retry ? 'already_started' : 'sent'};
    if (cmd === 'pty_write' || cmd === 'pty_prune' || cmd === 'pty_forget') return;
    throw new Error('Unexpected boundary call: '+cmd);
  } };
  const timer = (fn, ms, repeat=0) => { const id=++timerId; timers.set(id,{fn,at:clock+ms,repeat}); return id; };
  class FixtureDate extends Date { static now() { return clock; } }
  const context = vm.createContext({ fixture, console, URLSearchParams, Uint8Array, ArrayBuffer, Date: FixtureDate,
    setTimeout:(fn,ms=0)=>timer(fn,ms), clearTimeout:id=>timers.delete(id),
    setInterval:(fn,ms)=>timer(fn,ms,ms), clearInterval:id=>timers.delete(id),
    // Um quadro a cada 16 ms no relogio falso, COR-3.
    requestAnimationFrame:fn=>timer(()=>fn(clock),16), cancelAnimationFrame:id=>timers.delete(id),
    localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
    window:{location:{search:''},addEventListener(type,fn){(windowListeners[type] ||= []).push(fn);},devicePixelRatio:1,matchMedia:()=>({addEventListener(){},removeEventListener(){}}),setInterval:(fn,ms)=>timer(fn,ms,ms),clearInterval:id=>timers.delete(id)},
    document:{hasFocus:()=>true,visibilityState:'visible',addEventListener(){},body:{appendChild(){}},createElement:()=>({isConnected:true,setAttribute(){},appendChild(child){child.parentElement=this;}})},
  });
  vm.runInContext(output.outputFiles[0].text, context);
  async function advance(ms) {
    const until=clock+ms;
    for (;;) {
      const due=[...timers.entries()].filter(([,entry])=>entry.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];
      if (!due) break;
      const [id,entry]=due; clock=entry.at; timers.delete(id);
      if (entry.repeat) timers.set(id,{...entry,at:clock+entry.repeat});
      await entry.fn();
      for (let i=0;i<12;i++) await Promise.resolve();
    }
    clock=until;
  }
  const fire = (type) => (windowListeners[type] || []).forEach((fn) => fn({ type }));
  return { runtime: context.runtime, fixture, advance, storage, now: () => clock, schedule: timer, fire };
}
const mac = {id:1,pid:1001,tag:'mac-session',cwd:'/fixture/mac',cols:120,rows:32};
const phone = {id:2,pid:1002,tag:'phone-session',cwd:'/fixture/phone',cols:80,rows:24};
const settle = async () => { for (let i=0;i<30;i++) await Promise.resolve(); };
const host = () => ({getBoundingClientRect:()=>({width:350,height:480,bottom:480}),appendChild(child){child.parentElement=this;}});

test('default profile aliases refresh on desktop and phone even without usage data', async () => {
  for (const desktop of [true, false]) {
    const s = scenario({ desktop, alive: [{ ...mac }] });
    s.fixture.metrics = [{ id: 1, tag: mac.tag, available: true, agent: 'Codex', agentProfile: null }];
    s.fixture.accounts = [{ id: 'codex', label: 'Minha eQUIPE', alias: 'Minha eQUIPE' }];
    await s.runtime.hydrate();
    // Sem tecla nem saida o runtime entra no modo ocioso depois de um minuto e
    // le uso e contas a cada minuto: cada etapa cobre duas leituras dessas.
    await s.advance(150_000);
    const session = s.runtime.getSession(mac.tag);
    assert.equal(s.runtime.sessionProfileLabel(session.activity), 'Minha eQUIPE');
    const events = [];
    s.runtime.subscribe((event) => events.push(event));
    s.fixture.accounts = [{ id: 'codex', label: 'Outra Conta', alias: 'Outra Conta' }];
    await s.advance(150_000);
    assert.equal(s.runtime.sessionProfileLabel(session.activity), 'Outra Conta');
    assert.ok(events.some((event) => event.type === 'activity' && event.id === mac.tag), 'alias-only changes redraw the card');
    s.fixture.accounts = [{ id: 'codex', label: 'pessoa' }];
    await s.advance(150_000);
    assert.equal(s.runtime.sessionProfileLabel(session.activity), null);
  }
});

test('phone exit and error reflow retained history locally without remote resize or control calls',async()=>{
  const s=scenario({desktop:false,alive:[{...mac,view:{id:1,owner:'local',leaseId:1,revision:1,cols:120,rows:32}}]});
  await s.runtime.hydrate();
  const session=s.runtime.getSession('mac-session');
  s.runtime.hostTerminal(session.id,host()); await settle();
  s.fixture.listeners.get('pty://view')({id:1,owner:'local',leaseId:9,revision:99,cols:120,rows:32});
  session.term.write('final output');
  const after=s.fixture.calls.length;
  s.fixture.listeners.get('pty://exit')({id:1,code:0}); await s.advance(500);
  assert.equal(session.status,'exited'); assert.equal(session.term.cols,45);
  assert.equal(s.fixture.output.join(''),'final output');
  s.runtime.releaseTerminal(session.id);
  session.term.resize(120,32);
  s.runtime.hostTerminal(session.id,host()); await settle();
  assert.equal(session.term.cols,45,'Returning to history must fit without waiting for a size change');
  const original=s.fixture.invoke.bind(s.fixture);
  s.fixture.invoke=(cmd,args)=>{if(cmd==='pty_spawn') return Promise.reject(new Error('failed fixture'));return original(cmd,args);};
  session.term.resize(120,32);
  s.runtime.reopen(session.id); await settle();
  assert.equal(session.status,'error'); assert.equal(session.term.cols,45);
  assert.equal(s.fixture.calls.slice(after).some(call=>['pty_resize','pty_view_claim','pty_view_renew','pty_write'].includes(call.cmd)),false);
});

test('reused PTY ID adopts the replacement process view even after high old revisions', async () => {
  const s = scenario({desktop:false,alive:[{...mac,view:{id:1,owner:'local',leaseId:8,revision:50,cols:120,rows:32}}]});
  await s.runtime.hydrate();
  const session = s.runtime.getSession('mac-session');
  const oldView = session.viewport;
  s.fixture.alive = [{...mac,pid:2001,cols:45,rows:28,view:{id:1,owner:'remote',leaseId:2,revision:2,cols:45,rows:28}}];
  await s.advance(3200);
  assert.notEqual(session.viewport, oldView);
  assert.equal(session.viewport.latest.revision,2);
  assert.equal(session.term.cols,45);
  assert.equal(session.pid,2001);
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_view_release'),false);
});

test('connection loss retires pending claims and input before a same-ID replacement reconnects', async () => {
  const s = scenario({desktop:false,alive:[{...mac,view:{id:1,owner:'local',leaseId:8,revision:50,cols:120,rows:32}}]});
  await s.runtime.hydrate();
  const session=s.runtime.getSession('mac-session'); const original=s.fixture.invoke.bind(s.fixture);
  let grant;
  s.fixture.invoke=(cmd,args)=>cmd==='pty_view_claim' ? new Promise(resolve=>{grant=resolve;}) : original(cmd,args);
  session.host=host();
  const claim=s.runtime.requestTerminalControl(session.id);
  s.runtime.insertText(session.id,'input for the old process');
  s.fixture.remoteState={status:'disconnected',features:[]}; s.fixture.remoteListener(s.fixture.remoteState);
  s.fixture.alive=[{...mac,pid:2001,view:{id:1,owner:'local',leaseId:1,revision:1,cols:120,rows:32}}];
  s.fixture.invoke=original;
  s.fixture.remoteState={status:'connected',features:['terminal-mobile-v1']}; s.fixture.remoteListener(s.fixture.remoteState);
  await settle();
  grant({id:1,owner:'remote',leaseId:9,revision:51,cols:45,rows:28}); await claim;
  await settle();
  assert.equal(session.pid,2001);
  assert.equal(session.viewport.latest.revision,2);
  assert.equal(session.viewport.owned,true);
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_view_release'),false);
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_write'),false,'Pending input belongs only to its original process');
});

test('visible phone spawn and reopen apply the server view and claim measured dimensions', async () => {
  const s=scenario({desktop:false}); await s.runtime.hydrate();
  const id=s.runtime.openSession('/fixture/phone');
  s.runtime.hostTerminal(id,host());
  await settle();
  let session=s.runtime.getSession(id);
  assert.equal(session.status,'running');
  assert.equal(session.viewport?.owned,true);
  assert.equal(session.term.cols,45);
  assert.equal(s.fixture.calls.filter(call=>call.cmd==='pty_view_claim').length,1);
  s.fixture.listeners.get('pty://exit')({id:session.ptyId,code:0});
  await s.advance(500);
  s.runtime.reopen(id); await settle();
  assert.equal(session.status,'running');
  assert.equal(session.viewport?.owned,true);
  assert.equal(s.fixture.calls.filter(call=>call.cmd==='pty_view_claim').length,2);
});

test('phone spawn completed after leaving does not claim an invisible terminal', async () => {
  const s=scenario({desktop:false}); await s.runtime.hydrate();
  const id=s.runtime.openSession('/fixture/phone');
  s.runtime.hostTerminal(id,host()); s.runtime.releaseTerminal(id);
  await settle();
  assert.equal(s.runtime.getSession(id).viewport?.latest?.revision,1);
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_view_claim'),false);
});

test('identical metadata republishes for a replacement PTY despite late old publication success', async () => {
  const s=scenario({alive:[mac],saved:[{id:'mac-session',cwd:'/fixture/mac',name:'Meu terminal',subtitle:'Equipe'}]});
  const original=s.fixture.invoke.bind(s.fixture); let finishOld; let publications=0;
  s.fixture.invoke=async(cmd,args)=>{ if(cmd==='pty_presentation'){publications++; if(publications===1) return new Promise(resolve=>{finishOld=resolve;}); if(publications===2) throw new Error('retry fixture');} return original(cmd,args); };
  await s.runtime.hydrate(); await s.advance(150);
  s.fixture.alive=[{...mac,pid:2001}];
  await s.advance(3200);
  assert.equal(publications,2);
  finishOld(); await settle();
  s.runtime.persist(); await s.advance(150);
  assert.equal(publications,3,'Old completion cannot suppress retry for the new process');
  await s.runtime.restart('mac-session'); await settle(); await s.advance(150);
  assert.equal(publications,4,'Same card metadata must be published again after replacing PTY ID');
});

test('desktop reload adopts a live iPhone PTY absent from local storage without killing it', async () => {
  const s=scenario({alive:[phone]}); await s.runtime.hydrate(); await s.advance(150);
  assert.equal(s.fixture.alive.length,1, 'Reload must preserve the live remote shell');
  const sessions=s.runtime.getState().sessions;
  assert.equal(sessions.length,1); assert.equal(sessions[0].ptyId,2); assert.equal(sessions[0].status,'running');
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_kill'),false);
  assert.equal(JSON.parse(s.storage.get('cialai_terminals')).sessions[0].id,'phone-session');
});

test('desktop discovers new iPhone sessions after initial hydration and preserves local metadata', async () => {
  const s=scenario({alive:[mac],saved:[{id:'mac-session',cwd:'/fixture/mac',name:'My work',customName:true,pinned:true}]});
  await s.runtime.hydrate(); await s.advance(150);
  s.fixture.alive.push(phone); await s.advance(4000);
  const sessions=s.runtime.getState().sessions;
  assert.equal(sessions.length,2); assert.equal(sessions[0].name,'My work'); assert.equal(sessions[0].pinned,true);
  assert.equal(sessions[1].ptyId,2); assert.equal(sessions[1].status,'running');
  await s.advance(4000); assert.equal(s.runtime.getState().sessions.length,2,'Polling must not duplicate sessions');
  assert.equal(s.fixture.calls.filter(call=>call.cmd==='pty_attach'&&call.args.id===2).length,1);
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_kill'),false);
});

test('an initially empty desktop discovers the first PTY opened on the phone', async () => {
  const s=scenario(); await s.runtime.hydrate();
  s.fixture.alive.push(phone); await s.advance(4000);
  assert.equal(s.runtime.getState().sessions[0]?.ptyId,2);
  assert.equal(s.runtime.getState().selectedId,'phone-session');
});

test('phone adopts the Mac card presentation and order, without publishing over it', async () => {
  const s = scenario({desktop:false,alive:[
    {...mac,presentation:{name:'Geral',subtitle:'Equipe',color:'ordinum',pinned:true,order:1,revision:3}},
    {...phone,presentation:{name:'Servidor',subtitle:'Plantão',color:'verde',pinned:false,order:0,revision:2}},
  ]});
  await s.runtime.hydrate(); await s.advance(150);
  const sessions = s.runtime.orderedSessions();
  assert.equal(sessions[0].name, 'Geral'); assert.equal(sessions[0].subtitle, 'Equipe');
  assert.equal(sessions[0].pinned, true); assert.equal(sessions[1].name, 'Servidor');
  assert.equal(s.fixture.calls.some(call => call.cmd === 'pty_presentation'), false, 'adotar não republica por cima');
});

test('desktop publishes only card presentation with local metadata authoritative', async () => {
  const s = scenario({alive:[{...mac,presentation:{name:'Remote name'}}],saved:[{id:'mac-session',cwd:'/fixture/mac',name:'Meu terminal',subtitle:'Revisão',customName:true,pinned:true}]});
  await s.runtime.hydrate(); await s.advance(150);
  const call = s.fixture.calls.find(call => call.cmd === 'pty_presentation');
  assert.equal(call?.args.presentation.name, 'Meu terminal');
  assert.equal(call.args.presentation.subtitle, 'Revisão');
  assert.deepEqual(Object.keys(call.args.presentation).sort(), ['color','icon','name','order','pinned','subtitle']);
  // Loja antiga, sem o campo: o card publica o icone padrao, nulo.
  assert.equal(call.args.presentation.icon, null);
});

test('o icone do card fica salvo, vai ao Rust e volta quando o celular o troca', async () => {
  const s = scenario({
    alive: [{...mac, presentation: {name:'Meu terminal', subtitle:'', color:'azul', icon:'rocket', pinned:false, order:0, revision:1}}],
    saved: [{id:'mac-session', cwd:'/fixture/mac', name:'Meu terminal', subtitle:'', customName:true, color:'azul', icon:'rocket'}],
  });
  await s.runtime.hydrate(); await s.advance(150);
  const session = s.runtime.getSession('mac-session');
  assert.equal(session.icon, 'rocket', 'a loja local restaura o icone');

  // Trocar no computador publica o icone novo e grava na loja.
  s.runtime.setSessionIcon(session.id, 'database');
  await s.advance(200); await settle();
  const published = s.fixture.calls.filter(call => call.cmd === 'pty_presentation').at(-1);
  assert.equal(published?.args.presentation.icon, 'database');
  assert.equal(JSON.parse(s.storage.get('cialai_terminals')).sessions[0].icon, 'database');

  // Um id fora do registro volta ao padrao.
  s.runtime.setSessionIcon(session.id, 'nao-existe');
  assert.equal(session.icon, null);

  // O celular tira o icone: a revisao maior vence e o card volta ao padrao.
  s.runtime.setSessionIcon(session.id, 'database');
  await s.advance(200); await settle();
  const revision = s.fixture.alive[0].presentation.revision;
  s.fixture.alive[0].presentation = {...s.fixture.alive[0].presentation, icon:null, revision: revision + 1};
  await s.advance(3200); await settle();
  assert.equal(session.icon, null, 'o computador adota a remocao feita no celular');
});

test('a stale discovery response cannot mark a newly spawned local PTY as exited', async () => {
  const s=scenario(); await s.runtime.hydrate();
  const original=s.fixture.invoke.bind(s.fixture);
  let finishList;
  s.fixture.invoke=async(cmd,args)=>{
    if (cmd==='pty_list') return new Promise(resolve=>{finishList=resolve;});
    if (cmd==='pty_spawn') return {...mac,tag:args.tag};
    return original(cmd,args);
  };
  await s.advance(3000);
  const id=s.runtime.openSession('/fixture/mac');
  for(let i=0;i<12;i++) await Promise.resolve();
  assert.equal(s.runtime.getSession(id).status,'running');
  finishList([]);
  for(let i=0;i<12;i++) await Promise.resolve();
  assert.equal(s.runtime.getSession(id).status,'running');
});

test('desktop restores saved history and resumes the agent once the new shell is quiet', async () => {
  const conversation = 'ef374958-11c4-4e44-8fce-798df3af068e';
  const s = scenario({ saved: [{ id: 'lost-session', cwd: '/fixture/lost', name: 'Perdida' }] });
  s.fixture.saved = { 'lost-session': { tag: 'lost-session', cwd: '/fixture/lost', cols: 100, rows: 30, updatedAtMs: 0, historyBytes: 5,
    resume: { agent: 'Claude Code', sessionId: conversation, command: `claude --resume ${conversation}` } } };
  s.fixture.history = { 'lost-session': [...Buffer.from('antes')] };
  const text = () => s.fixture.output.map(value => typeof value === 'number' ? String.fromCharCode(value) : value).join('');
  await s.runtime.hydrate(); await settle();
  const session = s.runtime.getSession('lost-session');
  assert.equal(session.status, 'disconnected');
  assert.match(text(), /antes/);
  assert.match(text(), /Histórico restaurado/);
  assert.equal(session.saved.resume.agent, 'Claude Code');
  assert.equal(JSON.stringify(s.fixture.calls.find(call => call.cmd === 'pty_prune')?.args), JSON.stringify({ keep: ['lost-session'] }));
  const reopening = s.runtime.reopen('lost-session'); await settle();
  assert.equal(session.status, 'running');
  assert.equal(s.fixture.calls.find(call => call.cmd === 'pty_spawn').args.restore, true, 'Reopening a lost terminal asks for its saved conversation');
  assert.equal(s.fixture.calls.some(call => call.cmd === 'pty_write'), false, 'Nothing is typed before the shell prints its prompt');
  s.fixture.calls.find(call => call.cmd === 'pty_spawn').args.onOutput.onmessage(new Uint8Array([36, 32]));
  await s.advance(10000); await reopening;
  assert.equal(s.fixture.calls.some(call => call.cmd === 'pty_write'), false, 'The backend validates and owns command execution');
  assert.equal(JSON.stringify(s.fixture.calls.filter(call => call.cmd === 'pty_resume_agent').map(call => call.args)), JSON.stringify([
    {id:session.ptyId,tag:'lost-session',sessionId:conversation},
    {id:session.ptyId,tag:'lost-session',sessionId:conversation,retry:true},
    {id:session.ptyId,tag:'lost-session',sessionId:conversation,retry:true},
    {id:session.ptyId,tag:'lost-session',sessionId:conversation,retry:true},
  ]));
});

// Ao sair, a faixa de Abrir shell devolve as linhas que ocupava enquanto o
// shell ainda abre, e a mudanca nao vai ao PTY que nasce. Ao nascer, ele
// mostra o proprio tamanho, e o encaixe seguinte manda o de agora.
test('o painel que cresce enquanto o shell abre chega ao PTY', async () => {
  const s = scenario({ saved: [{ id: 'lost-session', cwd: '/fixture/lost', name: 'Perdida' }] });
  s.fixture.saved = { 'lost-session': { tag: 'lost-session', cwd: '/fixture/lost', cols: 100, rows: 30, updatedAtMs: 0, historyBytes: 5, resume: null } };
  s.fixture.history = { 'lost-session': [...Buffer.from('antes')] };
  await s.runtime.hydrate(); await settle();
  s.runtime.hostTerminal('lost-session', host()); await settle();
  const session = s.runtime.getSession('lost-session');
  const invoke = s.fixture.invoke;
  s.fixture.invoke = async function (cmd, args) {
    if (cmd === 'pty_spawn') { s.fixture.fitSize = { cols: 45, rows: 31 }; session.term.resize(45, 31); }
    return invoke.call(this, cmd, args);
  };
  await s.runtime.reopen('lost-session'); await settle();
  assert.equal(session.status, 'running');
  assert.deepEqual([session.term.cols, session.term.rows], [45, 31]);
  assert.equal(JSON.stringify(s.fixture.calls.filter(call => call.cmd === 'pty_resize').map(call => call.args)), JSON.stringify([{ id: session.ptyId, cols: 45, rows: 31 }]), 'o PTY recebe o tamanho do painel sem a faixa');
});

// Encaixe no meio do historico restaurado mudaria o tamanho em que ele foi
// gravado: o painel que aparece agora espera o historico terminar.
test('o encaixe espera o historico restaurado voltar no tamanho gravado', async () => {
  const s = scenario({ saved: [{ id: 'lost-session', cwd: '/fixture/lost', name: 'Perdida' }] });
  s.fixture.saved = { 'lost-session': { tag: 'lost-session', cwd: '/fixture/lost', cols: 100, rows: 30, updatedAtMs: 0, historyBytes: 5, resume: null } };
  s.fixture.history = { 'lost-session': [...Buffer.from('antes')] };
  s.fixture.deferWrites = [];
  await s.runtime.hydrate(); await settle();
  const session = s.runtime.getSession('lost-session');
  assert.deepEqual([session.term.cols, session.term.rows], [100, 30], 'o historico entra no tamanho gravado');
  s.runtime.hostTerminal('lost-session', host()); await settle();
  s.runtime.fitAndResize('lost-session'); await s.advance(100);
  assert.deepEqual([session.term.cols, session.term.rows], [100, 30], 'nenhum encaixe muda o tamanho no meio do historico');
  const done = s.fixture.deferWrites.splice(0);
  s.fixture.deferWrites = null;
  done.forEach((callback) => callback()); await settle();
  assert.deepEqual([session.term.cols, session.term.rows], [45, 28], 'terminado o historico, o terminal encaixa no painel');
});

for (const count of [5, 10, 20]) test(`desktop resumes ${count} saved conversations through the guarded backend without mixing PTYs`, async () => {
  const saved = Array.from({length:count}, (_, i) => ({id:`restore-${i}`,cwd:`/fixture/${i}`,name:`fixture-${i}`}));
  const s = scenario({saved});
  s.fixture.saved = Object.fromEntries(saved.map((entry, i) => [entry.id, {tag:entry.id,cwd:entry.cwd,cols:80,rows:24,historyBytes:0,
    resume:{agent:i%2 ? 'Codex':'Claude Code',sessionId:`ef374958-11c4-4e44-8fce-${String(i).padStart(12,'0')}`,command:'fixture-only',profileKey:`profile-${i%3}`}}]));
  await s.runtime.hydrate(); await settle();
  const running = saved.map((entry) => s.runtime.reopen(entry.id));
  for (let i=0;i<5;i++) await settle();
  const spawns = s.fixture.calls.filter((call) => call.cmd === 'pty_spawn');
  assert.equal(spawns.length, count);
  for (const call of spawns) call.args.onOutput.onmessage(new Uint8Array([36,32]));
  await s.advance(30000); await Promise.all(running);
  const starts = s.fixture.calls.filter((call) => call.cmd === 'pty_resume_agent' && !call.args.retry);
  assert.equal(starts.length,count);
  for (const entry of saved) {
    const session = s.runtime.getSession(entry.id);
    const calls = starts.filter((call) => call.args.tag === entry.id);
    assert.equal(calls.length,1);
    assert.equal(calls[0].args.id,session.ptyId);
    assert.equal(calls[0].args.sessionId,s.fixture.saved[entry.id].resume.sessionId);
  }
  assert.equal(s.fixture.calls.some((call) => call.cmd === 'pty_write'), false);
});

for (const recovers of [true, false]) test(`daemon draining before command delivery ${recovers ? 'recovers' : 'fails recoverably'} with bounded retries`, async () => {
  const conversation = 'ef374958-11c4-4e44-8fce-798df3af068e';
  const s = scenario({saved:[{id:'draining-session',cwd:'/fixture'}]});
  s.fixture.saved = {'draining-session':{tag:'draining-session',cwd:'/fixture',historyBytes:0,
    resume:{agent:'Codex',sessionId:conversation,command:'fixture',profileKey:'codex-fixture'}}};
  let requests=0, executed=0;
  const original=s.fixture.invoke.bind(s.fixture);
  s.fixture.invoke=async(cmd,args)=>{
    if(cmd==='pty_resume_agent') {
      s.fixture.calls.push({cmd,args}); requests++;
      if(!recovers || requests<3) return {status:'waiting',compatibility:{daemonStatus:'draining'}};
      if(requests===3) {executed++;return {status:'sent'};}
      return {status:'already_started'};
    }
    return original(cmd,args);
  };
  await s.runtime.hydrate();await settle();
  const running=s.runtime.reopen('draining-session');await settle();
  s.fixture.calls.find(call=>call.cmd==='pty_spawn').args.onOutput.onmessage(new Uint8Array([36,32]));
  await s.advance(10000);await running;
  assert.equal(requests,4,'retry budget must stay finite');
  assert.equal(executed,recovers ? 1 : 0);
  assert.equal(s.runtime.getSession('draining-session').saved.resume.sessionId,conversation);
  assert.equal(s.runtime.getSession('draining-session').resumeState,recovers ? 'sent':'failed');
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_write'),false);
});

function savedResumeScenario(tag) {
  const conversation = 'ef374958-11c4-4e44-8fce-798df3af068e';
  const s = scenario({saved:[{id:tag,cwd:'/fixture'}]});
  s.fixture.saved = {[tag]:{tag,cwd:'/fixture',historyBytes:0,
    resume:{agent:'Codex',sessionId:conversation,command:'fixture',profileKey:'codex-fixture'}}};
  return {...s, tag, conversation};
}

async function reopenWithPrompt(s) {
  await s.runtime.hydrate(); await settle();
  const running = s.runtime.reopen(s.tag); await settle();
  s.fixture.calls.find(call=>call.cmd==='pty_spawn').args.onOutput.onmessage(new Uint8Array([36,32]));
  return {running};
}

for (const recovers of [true, false]) test(`resume observes a late transient after already_started and ${recovers ? 'recovers' : 'reports the backend refusal'}`, async () => {
  const s = savedResumeScenario(`late-transient-${recovers}`);
  const original = s.fixture.invoke.bind(s.fixture);
  let firstSentAt, retrySentAt, deliveries = 0, earlyPolls = 0, waitingPolls = 0, latePolls = 0;
  s.fixture.invoke = async (cmd,args) => {
    if (cmd !== 'pty_resume_agent') return original(cmd,args);
    s.fixture.calls.push({cmd,args});
    assert.equal(args.sessionId,s.conversation,'every observation keeps the exact saved UUID');
    if (firstSentAt === undefined) {
      firstSentAt = s.now(); deliveries++;
      return {status:'sent'};
    }
    assert.equal(args.retry,true,'the backend must authorize any retry');
    if (s.now() - firstSentAt < 2400) { earlyPolls++; return {status:'already_started'}; }
    if (s.now() - firstSentAt < 3600) {
      waitingPolls++;
      return {status:'waiting',compatibility:{daemonStatus:'draining'}};
    }
    latePolls++;
    if (!recovers) throw new Error('fixture: shell is busy; refusing unsafe resend');
    if (retrySentAt === undefined) { retrySentAt = s.now(); deliveries++; return {status:'sent'}; }
    return {status:'already_started'};
  };
  const {running} = await reopenWithPrompt(s);
  await s.advance(60000); await running;
  assert.ok(earlyPolls > 0,'observe already_started while the CLI is still starting');
  assert.ok(waitingPolls > 0,'keep observing long enough to catch draining after 2.4 seconds');
  assert.ok(latePolls > 0,'ask the backend again after draining');
  assert.equal(deliveries,recovers ? 2 : 1,'only the backend decides whether another command is safe');
  assert.equal(s.runtime.getSession(s.tag).resumeState,recovers ? 'sent' : 'failed');
  assert.equal(s.runtime.getSession(s.tag).saved.resume.sessionId,s.conversation);
  const requests = s.fixture.calls.filter(call=>call.cmd==='pty_resume_agent').length;
  assert.ok(requests <= 40,'observation and retries have a finite budget');
  await s.advance(60000);
  assert.equal(s.fixture.calls.filter(call=>call.cmd==='pty_resume_agent').length,requests,'observation eventually stops');
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_write'),false,'the UI never types a resume command');
});

for (const prior of ['failed','sent']) test(`manual resume after a ${prior} attempt requests guarded retry with the same UUID`, async () => {
  const s = savedResumeScenario(`manual-retry-${prior}`);
  const original = s.fixture.invoke.bind(s.fixture);
  let manual = false;
  s.fixture.invoke = async (cmd,args) => {
    if (cmd !== 'pty_resume_agent') return original(cmd,args);
    s.fixture.calls.push({cmd,args});
    if (!manual && prior === 'failed') throw new Error('fixture transient startup failure');
    return {status:args.retry ? 'already_started' : 'sent'};
  };
  const {running} = await reopenWithPrompt(s);
  await s.advance(60000); await running;
  const session = s.runtime.getSession(s.tag);
  assert.equal(session.resumeState,prior,'the original attempt has completed');
  const ptyId = session.ptyId;
  const before = s.fixture.calls.length;
  manual = true;
  const retrying = s.runtime.reopen(s.tag); await settle();
  await s.advance(60000); await retrying;
  const retries = s.fixture.calls.slice(before).filter(call=>call.cmd==='pty_resume_agent');
  assert.ok(retries.length > 0,'the manual action reaches the backend');
  assert.ok(retries.every(call=>call.args.retry === true),'a previous attempt requires retry:true from the first manual request');
  assert.ok(retries.every(call=>call.args.sessionId === s.conversation),'manual retry preserves the exact UUID');
  assert.ok(retries.every(call=>call.args.id === ptyId),'manual retry remains bound to the same live PTY');
  assert.equal(session.saved.resume.sessionId,s.conversation);
  assert.equal(s.fixture.calls.slice(before).some(call=>['pty_write','pty_spawn'].includes(call.cmd)),false,'retry uses the guarded backend on the existing shell');
});

for (const profileCount of [1,3]) test(`twenty saved conversations in one cwd sharing ${profileCount === 1 ? 'one profile' : 'three profiles'} all start while earlier resumes are observed`, async () => {
  const saved = Array.from({length:20},(_,i)=>({id:`shared-profile-${i}`,cwd:'/fixture/shared'}));
  const s = scenario({saved});
  s.fixture.saved = Object.fromEntries(saved.map((entry,i)=>[entry.id,{tag:entry.id,cwd:entry.cwd,historyBytes:0,
    resume:{agent:'Codex',sessionId:`ef374958-11c4-4e44-8fce-${String(i).padStart(12,'0')}`,command:'fixture',profileKey:`shared-profile-${i%profileCount}`}}]));
  const original = s.fixture.invoke.bind(s.fixture);
  let active = 0, peak = 0, completed = 0;
  const profiles = new Map(), starts = new Map();
  s.fixture.invoke = async (cmd,args) => {
    if (cmd !== 'pty_resume_agent') return original(cmd,args);
    s.fixture.calls.push({cmd,args});
    const profile = s.fixture.saved[args.tag].resume.profileKey;
    const inProfile = (profiles.get(profile) || 0) + 1;
    profiles.set(profile,inProfile); peak = Math.max(peak,++active);
    assert.ok(active <= 2,'at most two backend resume calls may be in flight');
    assert.equal(inProfile,1,'one profile cannot have overlapping backend resume calls');
    assert.equal(args.sessionId,s.fixture.saved[args.tag].resume.sessionId,'every call keeps its conversation UUID');
    if (!args.retry) {
      assert.equal(starts.has(args.tag),false,'each conversation starts only once');
      starts.set(args.tag,s.now());
    }
    await new Promise(resolve=>s.schedule(resolve,50));
    active--; profiles.set(profile,inProfile-1);
    return {status:args.retry ? 'already_started' : 'sent'};
  };
  await s.runtime.hydrate(); await settle();
  const running = saved.map(entry=>s.runtime.reopen(entry.id).then(()=>{completed++;}));
  await settle();
  for (const call of s.fixture.calls.filter(call=>call.cmd==='pty_spawn')) call.args.onOutput.onmessage(new Uint8Array([36,32]));
  await s.advance(10000);
  assert.equal(starts.size,20,'observation sleeps must not reserve the profile and starve later conversations');
  assert.ok([...starts.values()].every(at=>at<=10000),'every first command is delivered within ten virtual seconds');
  await s.advance(5000); await settle();
  assert.equal(completed,20,'all observation jobs finish within fifteen virtual seconds');
  assert.equal(active,0,'all fake IPC callbacks have completed');
  assert.ok([...profiles.values()].every(value=>value===0),'all profile gates are released');
  assert.equal(peak,profileCount===1 ? 1 : 2,'independent profiles use at most two slots while each profile serializes active calls');
  await Promise.all(running);
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_write'),false,'the UI never types a command');
});

for (const agent of ['Codex', 'Claude Code']) test(`three ${agent} cards in one cwd resume their own saved conversation`, async () => {
  const saved = Array.from({length:3}, (_,i) => ({id:`same-cwd-${i}`,cwd:'/fixture/shared'}));
  const s = scenario({saved});
  const uuids = saved.map((_,i) => `ef374958-11c4-4e44-8fce-${String(i).padStart(12,'0')}`);
  s.fixture.saved = Object.fromEntries(saved.map((entry,i) => [entry.id, {
    tag:entry.id,cwd:entry.cwd,historyBytes:0,
    resume:{agent,sessionId:uuids[i],command:'fixture',profileKey:`${agent}:default`},
  }]));
  await s.runtime.hydrate(); await settle();
  const running = saved.map(entry => s.runtime.reopen(entry.id));
  await settle();
  const spawns = s.fixture.calls.filter(call => call.cmd === 'pty_spawn');
  assert.equal(spawns.length,3);
  for (const call of spawns) call.args.onOutput.onmessage(new Uint8Array([36,32]));
  await s.advance(15000); await Promise.all(running);
  const first = s.fixture.calls.filter(call => call.cmd === 'pty_resume_agent' && !call.args.retry);
  assert.equal(first.length,3);
  assert.equal(new Set(first.map(call => call.args.id)).size,3,'each card owns a different PTY');
  for (const [i, entry] of saved.entries()) {
    const call = first.find(call => call.args.tag === entry.id);
    assert.equal(call?.args.sessionId,uuids[i],'same cwd cannot substitute another conversation');
    assert.equal(call.args.id,s.runtime.getSession(entry.id).ptyId);
  }
});

test('closing a resume queued behind the same profile prevents its backend call', async () => {
  const saved = ['first','closed'].map(id=>({id:`queued-${id}`,cwd:'/fixture'}));
  const s = scenario({saved});
  s.fixture.saved = Object.fromEntries(saved.map((entry,i)=>[entry.id,{tag:entry.id,cwd:entry.cwd,historyBytes:0,
    resume:{agent:'Codex',sessionId:`ef374958-11c4-4e44-8fce-${String(i).padStart(12,'0')}`,command:'fixture',profileKey:'shared-profile'}}]));
  const original = s.fixture.invoke.bind(s.fixture);
  let active = 0;
  s.fixture.invoke = async (cmd,args) => {
    if (cmd !== 'pty_resume_agent') return original(cmd,args);
    s.fixture.calls.push({cmd,args}); active++;
    await new Promise(resolve=>s.schedule(resolve,300)); active--;
    return {status:args.retry ? 'already_started' : 'sent'};
  };
  await s.runtime.hydrate(); await settle();
  const running = saved.map(entry=>s.runtime.reopen(entry.id)); await settle();
  for (const call of s.fixture.calls.filter(call=>call.cmd==='pty_spawn')) call.args.onOutput.onmessage(new Uint8Array([36,32]));
  await s.advance(500);
  assert.equal(active,1,'the first resume holds the profile gate');
  assert.equal(await s.runtime.closeSession('queued-closed'),true);
  await s.advance(15000); await Promise.all(running);
  assert.equal(s.fixture.calls.some(call=>call.cmd==='pty_resume_agent'&&call.args.tag==='queued-closed'),false,'a closed queued session never reaches the backend');
  assert.equal(s.runtime.getSession('queued-closed'),null,'the closed session is not restored by a late callback');
  assert.equal(active,0,'in-flight callbacks have completed');
});

test('the shell learns where the xterm cursor stands, below the history kept by a restart', async () => {
  const s = scenario();
  await s.runtime.hydrate();
  const id = s.runtime.openSession('/fixture/mac');
  await settle();
  const spawns = () => s.fixture.calls.filter(call => call.cmd === 'pty_spawn');
  assert.deepEqual([spawns().at(-1).args.cursorRow, spawns().at(-1).args.cursorCol], [1, 1]);
  s.runtime.getSession(id).term.buffer.active = { cursorY: 6, cursorX: 3 };
  await s.runtime.restart(id); await settle();
  assert.equal(spawns().length, 2);
  assert.deepEqual([spawns().at(-1).args.cursorRow, spawns().at(-1).args.cursorCol], [7, 4]);
});

test('the terminal records a software WebGL GPU without changing the renderer', async () => {
  const s = scenario();
  const names = ['Google SwiftShader', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)', 'llvmpipe (LLVM 15.0.7, 256 bits)'];
  for (const name of names) assert.equal(s.runtime.isSoftwareRenderer(name), true, name);
  for (const name of ['Apple M2', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Mali-G78', 'Adreno (TM) 730', '']) assert.equal(s.runtime.isSoftwareRenderer(name), false, name);
  s.fixture.glRenderer = names[1];
  await s.runtime.hydrate();
  const id = s.runtime.openSession('/fixture/one');
  await settle();
  s.runtime.hostTerminal(id, host()); await settle();
  assert.ok(s.runtime.getSession(id).webgl, 'WebGL stays loaded until a real WebView2 confirms the DOM renderer helps');
  assert.equal(s.fixture.webglDisposed, undefined);
  assert.deepEqual({ ...s.runtime.terminalRenderer() }, { webgl: true, gpu: names[1], software: true });
});

test('hardware WebGL stays on for the hosted terminal', async () => {
  const s = scenario();
  await s.runtime.hydrate();
  const id = s.runtime.openSession('/fixture/mac');
  await settle();
  s.runtime.hostTerminal(id, host()); await settle();
  assert.ok(s.runtime.getSession(id).webgl);
  assert.deepEqual({ ...s.runtime.terminalRenderer() }, { webgl: true, gpu: 'Apple M2', software: false });
});

test('closing a desktop session forgets its saved history', async () => {
  const s = scenario({ alive: [mac], saved: [{ id: 'mac-session', cwd: '/fixture/mac' }] });
  await s.runtime.hydrate(); await settle();
  assert.equal(await s.runtime.closeSession('mac-session'), true);
  assert.equal(JSON.stringify(s.fixture.calls.filter(call => call.cmd === 'pty_forget').map(call => call.args)), JSON.stringify([{ tag: 'mac-session' }]));
});

test('desktop migrates the legacy terminal store once when the Cialai key is empty', async () => {
  const legacy = JSON.stringify({ version: 2, sessions: [{ id: 'legacy', cwd: '/fixture/legacy' }], selectedId: 'legacy', recent: [] });
  const s = scenario({ alive: [{ ...mac, tag: 'legacy', cwd: '/fixture/legacy' }], storageEntries: [['oc_terminals', legacy]] });
  await s.runtime.hydrate(); await s.advance(150);
  assert.equal(s.runtime.getState().selectedId, 'legacy');
  assert.equal(JSON.parse(s.storage.get('cialai_terminals')).sessions[0].id, 'legacy');
});

test('phone migrates its isolated legacy store to the Cialai phone key', async () => {
  const legacy = JSON.stringify({ version: 2, sessions: [], selectedId: null, recent: ['/fixture/recent'] });
  const s = scenario({ desktop: false, storageEntries: [['oc_terminals_phone', legacy]] });
  await s.runtime.hydrate();
  assert.equal(JSON.stringify(s.runtime.getRecent()), JSON.stringify(['/fixture/recent']));
  assert.equal(s.storage.get('cialai_terminals_phone'), legacy);
});

test('an existing Cialai store wins over stale Control data', async () => {
  const current = JSON.stringify({ version: 2, sessions: [], selectedId: null, recent: ['/fixture/current'] });
  const legacy = JSON.stringify({ version: 2, sessions: [], selectedId: null, recent: ['/fixture/legacy'] });
  const s = scenario({ storageEntries: [['cialai_terminals', current], ['oc_terminals', legacy]] });
  await s.runtime.hydrate();
  assert.equal(JSON.stringify(s.runtime.getRecent()), JSON.stringify(['/fixture/current']));
  assert.equal(s.storage.get('cialai_terminals'), current);
});

/* ── estado depois de reconectar, EST-02.5 ─────────────────────────── */

// Duas sessoes de agente no celular, uma selecionada e uma estacionada. A
// ponte cai, o turno termina no computador durante a queda e a ponte volta.
// A lista tem de se corrigir sozinha, sem abrir a sessao estacionada e sem o
// replay da selecionada passar por Em execucao.
test('depois de reconectar as duas sessoes mostram a resposta entregue sem animar', async () => {
  const one = {id:1,pid:1001,tag:'agente-um',cwd:'/fixture/um',cols:80,rows:24,view:{id:1,owner:'local',leaseId:1,revision:1,cols:80,rows:24}};
  const two = {id:2,pid:1002,tag:'agente-dois',cwd:'/fixture/dois',cols:80,rows:24,view:{id:2,owner:'local',leaseId:1,revision:1,cols:80,rows:24}};
  const busy = (tag, id, cwd) => ({id,tag,pid:1000+id,available:true,cpuPercent:0.4,memoryBytes:1024,processes:3,
    foreground:{pid:2000+id,name:'claude',command:'claude',agent:'Claude Code',stopped:false,cwd},
    agent:'Claude Code',agentProfile:'claude',agentConfigDir:'/fixture/.claude',agentProfileName:null,shellCwd:cwd,
    agentTurn:{state:'busy',sinceMs:1},outputAgeMs:120});
  const done = (tag, id, cwd) => ({...busy(tag,id,cwd), agentTurn:{state:'done',sinceMs:2}, outputAgeMs:120_000});

  const s = scenario({desktop:false, alive:[one, two]});
  s.fixture.metrics = [busy('agente-um',1,'/fixture/um'), busy('agente-dois',2,'/fixture/dois')];
  await s.runtime.hydrate();
  await s.advance(400);
  await settle();

  const selected = s.runtime.getSession('agente-um');
  const parked = s.runtime.getSession('agente-dois');
  assert.ok(selected && parked, 'as duas sessoes entram na lista');
  s.runtime.selectSession(selected.id);
  s.runtime.hostTerminal(selected.id, host());
  await settle();
  assert.equal(s.runtime.describe(selected).code, 'agent-busy');
  assert.equal(s.runtime.describe(selected).animated, true, 'enquanto o turno corre o card anima');

  // A ponte cai. A evidencia de atividade morre junto: nada pode continuar
  // animando com o primeiro plano de antes da queda.
  s.fixture.remoteState = {status:'reconnecting',features:[]};
  s.fixture.remoteListener({status:'reconnecting'});
  await settle();
  assert.equal(s.runtime.describe(selected).animated, false, 'sem ponte nada anima');
  assert.equal(s.runtime.describe(parked).animated, false);

  // O turno termina no computador enquanto a ponte esta fora.
  s.fixture.metrics = [done('agente-um',1,'/fixture/um'), done('agente-dois',2,'/fixture/dois')];
  const attachesBefore = s.fixture.calls.filter(call => call.cmd === 'pty_attach' && call.args.id === 2).length;

  s.fixture.remoteState = {status:'connected',features:['terminal-mobile-v1']};
  s.fixture.remoteListener({status:'connected'});
  await settle();
  await s.advance(3200);
  await settle();

  for (const session of [selected, parked]) {
    const state = s.runtime.describe(session);
    assert.equal(state.code, 'agent-done', `${session.id} mostra a resposta entregue`);
    assert.equal(state.animated, false, `${session.id} para de animar`);
  }
  assert.equal(
    s.fixture.calls.filter(call => call.cmd === 'pty_attach' && call.args.id === 2).length,
    attachesBefore,
    'a sessao estacionada nao foi reanexada so para saber o estado',
  );

  // O replay da selecionada nao pode contar como saida nova.
  const replayed = s.runtime.getSession('agente-um');
  const before = replayed.lastOutputAt;
  replayed.outputChannel.onmessage({type:'replay', offset:0, length:8});
  replayed.outputChannel.onmessage(new Uint8Array([104,105,115,116,111,114,105,99]));
  await settle();
  assert.equal(replayed.lastOutputAt, before, 'o historico reenviado nao envelhece nem rejuvenesce a saida');
  assert.equal(s.runtime.describe(replayed).code, 'agent-done', 'o replay nao passa por Em execucao');
});

/* ── caminhos do Windows na interface, WIN-01.4 ────────────────────── */

test('um caminho do Windows entra uma vez em recentes, na raiz e no uso do plano', async () => {
  const windowsPath = 'C:\\Users\\ana\\Documents';
  const portable = 'C:/Users/ana/Documents';
  const s = scenario({desktop:true, alive:[]});
  await s.runtime.hydrate();

  // Primeira abertura pelo dialogo do sistema, que devolve barra invertida.
  const first = s.runtime.openSession(windowsPath);
  await settle();
  // Segunda abertura pelo caminho que o Rust devolve, ja portatil.
  s.runtime.openSession(portable);
  await settle();

  assert.deepEqual([...s.runtime.getRecent()], [portable], 'as duas formas do mesmo caminho sao um item so');
  const session = s.runtime.getSession(first);
  assert.equal(session.cwd, portable, 'a sessao guarda a forma portatil');
  assert.equal(session.explorer.root, portable, 'a raiz do explorador nasce igual ao caminho da sessao');

  // O uso do plano vem publicado com o caminho na forma do sistema, e o Rust
  // manda o id da conversa como o arquivo do agente o grava.
  const conversation = '5B1E9C7A-3D2F-4A8B-9C0D-1E2F3A4B5C6D';
  s.fixture.metrics = [{id:session.ptyId, tag:session.id, pid:4242, available:true, cpuPercent:1, memoryBytes:1024, processes:2,
    foreground:{pid:99, name:'claude', command:'claude', agent:'Claude Code', stopped:false, cwd:windowsPath, profile:'claude'},
    agent:'Claude Code', agentProfile:'claude', agentConfigDir:'C:\\Users\\ana\\.claude', agentProfileName:null,
    shellCwd:windowsPath, agentSessionId:conversation}];
  s.runtime.__applyMetricsForTest
    ? s.runtime.__applyMetricsForTest(s.fixture.metrics)
    : await s.advance(3000);
  await settle();

  assert.equal(session.activity?.shellCwd, portable, 'a pasta do shell chega portatil ao card');
  assert.equal(session.activity?.agentSessionId, conversation, 'o id da conversa chega ao card como o Rust o mandou');
  assert.equal(session.explorer.root, portable, 'a raiz do explorador nao troca a cada amostra');
  const windows = [{id:'session',label:'Sessão',usedPercent:10}];
  // O hook grava o id em minusculas e a pasta com barra invertida; o id casa
  // sem olhar a caixa nem a barra.
  const byId = s.runtime.sessionUsage({...session.activity, usage:{windows,
    sessions:[{sessionId:conversation.toLowerCase(), cwd:windowsPath, model:'Fable 5.1', contextUsedPercent:20, costUsd:1}]}});
  assert.equal(byId.matched, true, 'a conversa do agente casa pelo id, mesmo com as barras diferentes');
  assert.equal(byId.model, 'Fable 5.1');
  // Sem id, como num Rust antigo, a pasta continua casando nas duas formas.
  assert.equal(
    s.runtime.sessionUsage({...session.activity, agentSessionId:null, usage:{windows,
      sessions:[{cwd:portable, model:'Fable 5.1', contextUsedPercent:20, costUsd:1}]}}).matched,
    true,
    'sem id, a conversa do agente casa pela pasta mesmo com as duas formas do mesmo caminho',
  );
});

/* ── uso por conversa, casado pelo id da sessao do agente ──────────── */

test('duas sessoes na mesma pasta mostram cada uma o uso da propria conversa', async () => {
  const s = scenario({desktop:true, alive:[]});
  await s.runtime.hydrate();
  const firstId = s.runtime.openSession('/fixture/projeto');
  await settle();
  const secondId = s.runtime.openSession('/fixture/projeto');
  await settle();
  const first = s.runtime.getSession(firstId);
  const second = s.runtime.getSession(secondId);

  const metric = (session, agentSessionId) => ({id:session.ptyId, tag:session.id, pid:4000+session.ptyId, available:true, cpuPercent:1, memoryBytes:1024, processes:2,
    foreground:{pid:5000+session.ptyId, name:'claude', command:'claude', agent:'Claude Code', stopped:false, cwd:'/fixture/projeto', profile:'claude'},
    agent:'Claude Code', agentProfile:'claude', agentConfigDir:'/fixture/.claude', agentProfileName:null,
    shellCwd:'/fixture/projeto', agentSessionId});
  s.fixture.metrics = [metric(first, 'aaaa-1111'), metric(second, 'bbbb-2222')];
  await s.advance(3000);
  await settle();
  assert.equal(first.activity?.agentSessionId, 'aaaa-1111');
  assert.equal(second.activity?.agentSessionId, 'bbbb-2222');

  // O hook publica a mais nova primeiro; antes, as duas sessoes mostravam
  // essa entrada. Agora cada uma acha a sua pelo id.
  const usage = {windows:[{id:'session',label:'Sessão',usedPercent:10}], model:'Fable 5.1', sessions:[
    {sessionId:'bbbb-2222', cwd:'/fixture/projeto', model:'Opus 5.5', contextUsedPercent:82, costUsd:1005},
    {sessionId:'aaaa-1111', cwd:'/fixture/projeto', model:'Fable 5.1', contextUsedPercent:42, costUsd:1.83},
  ]};
  // O runtime vive noutro realm do `vm`: a copia rasa traz o objeto para o
  // prototipo deste lado antes da comparacao estrita.
  const plain = (value) => ({...value});
  const ofFirst = plain(s.runtime.sessionUsage({...first.activity, usage}));
  const ofSecond = plain(s.runtime.sessionUsage({...second.activity, usage}));
  assert.deepEqual(ofFirst, {model:'Fable 5.1', contextUsedPercent:42, costUsd:1.83, matched:true});
  assert.deepEqual(ofSecond, {model:'Opus 5.5', contextUsedPercent:82, costUsd:1005, matched:true});

  // Id conhecido que o hook ainda nao publicou: sem casamento, e sem cair na
  // pasta nem no modelo do perfil, porque as entradas da pasta sao de outras
  // conversas.
  const unknown = plain(s.runtime.sessionUsage({...first.activity, agentSessionId:'cccc-3333', usage}));
  assert.deepEqual(unknown, {model:null, contextUsedPercent:null, costUsd:null, matched:false});

  // Sem id, a pasta com duas conversas nao escolhe nenhuma; com uma so, e ela.
  const ambiguous = s.runtime.sessionUsage({...first.activity, agentSessionId:null, usage});
  assert.equal(ambiguous.matched, false, 'duas conversas na pasta e nenhum id: nenhuma e desta sessao');
  assert.equal(ambiguous.model, null);
  const single = plain(s.runtime.sessionUsage({...first.activity, agentSessionId:null, usage:{...usage, sessions:usage.sessions.slice(0, 1)}}));
  assert.deepEqual(single, {model:'Opus 5.5', contextUsedPercent:82, costUsd:1005, matched:true});
});

/* ── apresentacao com o Rust como fonte de verdade, MOB-03.2 ───────── */

test('o computador adota o nome dado pelo celular e um persist posterior nao o desfaz', async () => {
  const s = scenario({
    alive: [{...mac, presentation: {name:'Terminal do Mac', subtitle:'', color:null, pinned:false, order:0, revision:1}}],
    saved: [{id:'mac-session', cwd:'/fixture/mac', name:'Terminal do Mac', subtitle:'', customName:true}],
  });
  await s.runtime.hydrate();
  await s.advance(150);
  const session = s.runtime.getSession('mac-session');
  assert.equal(session.name, 'Terminal do Mac');

  // O celular renomeia: o Rust grava e a revisao sobe.
  s.fixture.alive[0].presentation = {name:'Relatórios', subtitle:'Fechamento', color:'verde', pinned:true, order:0, revision:2};
  await s.advance(3200);
  await settle();
  assert.equal(session.name, 'Relatórios', 'o computador adota o nome mais novo');
  assert.equal(session.subtitle, 'Fechamento');
  assert.equal(session.pinned, true);

  // Um persist posterior do computador nao pode republicar o nome antigo.
  const before = s.fixture.calls.filter(call => call.cmd === 'pty_presentation').length;
  s.runtime.persist();
  await s.advance(200);
  await settle();
  assert.equal(
    s.fixture.calls.filter(call => call.cmd === 'pty_presentation').length,
    before,
    'nada e republicado depois de adotar',
  );
  assert.equal(session.name, 'Relatórios');

  // Renomear no proprio computador continua publicando, com revisao maior.
  s.runtime.renameSession(session.id, 'Nome local');
  await s.advance(200);
  await settle();
  const published = s.fixture.calls.filter(call => call.cmd === 'pty_presentation').at(-1);
  assert.equal(published?.args.presentation.name, 'Nome local');
  assert.equal(s.fixture.alive[0].presentation.revision, 3, 'o Rust atribuiu a revisao seguinte');
});

/* ── outra sessao na mesma pasta, SES-02.1 ─────────────────────────── */

test('abrir outra sessao na mesma pasta deixa a primeira intacta', async () => {
  const s = scenario({desktop:false, alive:[{...mac, cwd:'/fixture/documentos', view:{id:1,owner:'local',leaseId:1,revision:1,cols:120,rows:32}}]});
  await s.runtime.hydrate();
  await settle();
  const first = s.runtime.getSession('mac-session');
  assert.ok(first, 'a sessão viva entra na lista');
  const firstPty = first.ptyId;

  // A ação Nova sessão nesta pasta chama `openSession` com o cwd da sessão.
  const secondId = s.runtime.openSession(first.cwd);
  await settle();
  const second = s.runtime.getSession(secondId);
  assert.ok(second, 'a segunda sessão foi criada');
  assert.notEqual(second.id, first.id, 'ids diferentes');
  assert.equal(second.cwd, first.cwd, 'mesma pasta');
  assert.notEqual(second.ptyId, firstPty, 'PTYs diferentes');
  assert.equal(s.runtime.getSession(first.id)?.ptyId, firstPty, 'a primeira segue com o mesmo PTY');
  assert.equal(first.status, 'running', 'e continua rodando');
  // Nenhuma das duas foi encerrada para a outra nascer.
  assert.equal(s.fixture.calls.some(call => call.cmd === 'pty_kill'), false);
});

/* ── cor e icone lembrados por pasta ───────────────────────────────── */

test('a sessao nova na mesma pasta nasce com a cor e o icone escolhidos antes', async () => {
  const s = scenario({ alive: [] });
  await s.runtime.hydrate();
  const firstId = s.runtime.openSession('/fixture/obra/');
  await settle();
  s.runtime.setSessionColor(firstId, 'azul');
  s.runtime.setSessionIcon(firstId, 'globe');
  const memory = JSON.parse(s.storage.get('cialai_terminals_looks'));
  assert.deepEqual(Object.keys(memory.folders), ['/fixture/obra'], 'a chave fica sem a barra do fim');

  const second = s.runtime.getSession(s.runtime.openSession('/fixture/obra'));
  assert.equal(second.color, 'azul', 'a cor da pasta volta');
  assert.equal(second.icon, 'globe', 'o icone da pasta volta');

  // Escolher o padrao de proposito vence a memoria e a apaga.
  const plain = s.runtime.getSession(s.runtime.openSession('/fixture/obra', { color: null, icon: null }));
  assert.equal(plain.color, null);
  assert.equal(plain.icon, null);
  const after = s.runtime.getSession(s.runtime.openSession('/fixture/obra'));
  assert.equal(after.color, null, 'a pasta esqueceu a escolha antiga');

  const other = s.runtime.getSession(s.runtime.openSession('/fixture/outra'));
  assert.equal(other.color, null, 'outra pasta nao herda nada');
});

test('restaurar sessoes salvas nao troca a cor pela da memoria da pasta', async () => {
  const saved = [{ id: 'antiga', cwd: '/fixture/obra', name: 'obra', color: null, icon: null, editor: { tabs: [], activeId: null, ratio: 0.5 }, explorer: { root: '/fixture/obra', expanded: [], followCwd: true } }];
  const storageEntries = [
    ['cialai_terminals', JSON.stringify({ version: 2, sessions: saved, selectedId: 'antiga', recent: [] })],
    ['cialai_terminals_looks', JSON.stringify({ version: 1, folders: { '/fixture/obra': { color: 'lima', icon: 'rocket', at: 1 } } })],
  ];
  const s = scenario({ storageEntries });
  await s.runtime.hydrate();
  const restored = s.runtime.getSession('antiga');
  assert.ok(restored);
  assert.equal(restored.color, null, 'a sessao salva volta como estava');
  assert.equal(restored.icon, null);
});

test('a renovacao da posse no computador repete o tamanho do ultimo encaixe', async () => {
  const s = scenario({ alive: [{ ...mac, view: { id: 1, owner: 'local', leaseId: 1, revision: 1, cols: 120, rows: 32 } }] });
  // No computador a posse e do webview; o roteiro padrao responde como o celular.
  const original = s.fixture.invoke.bind(s.fixture);
  s.fixture.invoke = async (cmd, args) => {
    const result = await original(cmd, args);
    return cmd === 'pty_view_claim' || cmd === 'pty_view_renew' ? { ...result, owner: 'local' } : result;
  };
  await s.runtime.hydrate();
  const session = s.runtime.getSession('mac-session');
  s.runtime.hostTerminal(session.id, host()); await settle();
  await s.runtime.requestTerminalControl(session.id); await settle();
  assert.ok(session.viewport.owned, 'o computador tem a posse');
  // Maximizar, abrir um painel ou trocar a fonte encaixa de novo por
  // `pty_resize`, sem passar pela posse.
  s.fixture.fitSize = { cols: 90, rows: 40 };
  s.runtime.fitAndResize(session.id);
  await s.advance(100);
  assert.deepEqual([session.term.cols, session.term.rows], [90, 40]);
  const before = s.fixture.calls.length;
  await s.advance(11_000);
  const renewals = s.fixture.calls.slice(before).filter((call) => call.cmd === 'pty_view_renew');
  assert.ok(renewals.length >= 2, 'a renovacao continua a cada 5 s');
  for (const call of renewals) assert.deepEqual([call.args.cols, call.args.rows], [90, 40], 'a renovacao nao volta ao tamanho de antes do encaixe');
  assert.deepEqual([session.term.cols, session.term.rows], [90, 40], 'o terminal fica no tamanho do painel');
});

test('trocar de sessao devolve o contexto WebGL, e perder o contexto encaixa o terminal de novo', async () => {
  const s = scenario({ alive: [{ ...mac }, { ...phone }] });
  await s.runtime.hydrate();
  const first = s.runtime.getSession('mac-session');
  const second = s.runtime.getSession('phone-session');
  s.runtime.hostTerminal(first.id, host()); await settle();
  assert.ok(first.webgl, 'o terminal em tela usa WebGL');
  s.runtime.hostTerminal(second.id, host()); await settle();
  assert.equal(first.webgl, null);
  assert.equal(s.fixture.contextsLost, 1, 'o contexto da sessao que saiu volta ao navegador na hora');
  assert.ok(second.webgl);
  s.fixture.fitSize = { cols: 70, rows: 30 };
  const refreshed = s.fixture.refreshed || 0;
  s.fixture.webglLoss();
  assert.equal(second.webgl, null, 'sem contexto o xterm fica no renderizador DOM');
  assert.deepEqual([second.term.cols, second.term.rows], [70, 30], 'o renderizador DOM mede a celula de novo');
  assert.ok((s.fixture.refreshed || 0) > refreshed, 'e redesenha a tela inteira');
});

test('o xterm sabe que o PTY do Windows e ConPTY, com o build do sistema', () => {
  assert.deepEqual(windowsPty({ os: 'windows', osBuild: 22631 }), { backend: 'conpty', buildNumber: 22631 });
  assert.deepEqual(windowsPty({ os: 'windows', osBuild: null }), { backend: 'conpty' }, 'sem o build o xterm desliga o refluxo, como no ConPTY antigo');
  assert.deepEqual(windowsPty({ os: 'windows', osBuild: 19045 }, { remote: true }), {}, 'o PTY de um Broto pode ser de outro sistema');
  assert.deepEqual(windowsPty({ os: 'windows', osBuild: 19045 }, { phone: true }), {}, 'o celular nao sabe o sistema do computador');
  assert.deepEqual(windowsPty({ os: 'macos', osBuild: null }), {});
  assert.deepEqual(windowsPty({ os: 'linux', osBuild: null }), {});
  const runtime = readFileSync(new URL('../src/terminals/runtime.js', import.meta.url), 'utf8');
  assert.match(runtime, /windowsPty: windowsPty\(platform\(\), \{ phone: isPhone\(\) \}\)/, 'todo terminal nasce com a informacao');
  assert.match(runtime, /terminal\.deviceId = info\.deviceId \|\| null;\n\s+applyPtyMode\(terminal\);/, 'a sessao de Broto perde a informacao');
  assert.match(runtime, /function applyPtyMode\(terminal\) \{\n\s+const pty = terminal\.status === 'disconnected' && terminal\.ptyId == null \? \{\} : windowsPty\(platform\(\), \{ phone: isPhone\(\), remote: Boolean\(terminal\.deviceId\) \}\);\n(?:\s+\/\/.*\n)*\s+if \(JSON\.stringify\(terminal\.term\.options\.windowsPty \|\| \{\}\) !== JSON\.stringify\(pty\)\) terminal\.term\.options\.windowsPty = pty;/, 'so o terminal sem PTY, com o historico restaurado, deixa de abrir linhas vazias ao crescer');
  assert.match(runtime, /function setStatus\(terminal, status\) \{\n(?:\s+if \(terminal\.status === 'running' && status === 'disconnected'\) armDisconnectSound\(terminal\);\n)?\s+terminal\.status = status;\n\s+applyPtyMode\(terminal\);/, 'o PTY que nasce ou volta devolve o modo do ConPTY antes da primeira saida');
  assert.match(runtime, /terminal\.replaying = true;\n\s+applyPtyMode\(terminal\);/, 'o historico restaurado entra sem o modo do ConPTY');
});

/* ── sessao com varios terminais, ABA-2 ───────────────────────────── */

// Os valores saem de outro contexto do vm: compara pelo conteudo.
const same = (actual, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)), message);

const storeV3 = (sessions, selectedId = sessions[0]?.id) => JSON.stringify({ version: 3, sessions, selectedId, recent: [] });
const savedTabs = (id, cwd, extra = [], active = id) => ({ id, cwd, name: id,
  terminals: [id, ...extra].map((tag) => ({ id: tag, title: '', customTitle: false, agent: null })), activeTerminalId: active });
const spawnOf = (s, tag) => s.fixture.calls.filter((call) => call.cmd === 'pty_spawn' && call.args.tag === tag).at(-1)?.args;
const allTerminals = (s) => s.runtime.getState().sessions.flatMap((session) => session.terminals);

test('a versao 2 vira 3 na chave nova, com um terminal por sessao, e a chave de antes segue na versao 2', async () => {
  for (const desktop of [true, false]) {
    const key = desktop ? 'cialai_terminals' : 'cialai_terminals_phone';
    const s = scenario({ desktop, saved: [{ id: 'mac-session', cwd: '/fixture/mac', name: 'Mac' }], alive: [{ ...mac }] });
    const writes = [];
    const set = s.storage.set.bind(s.storage);
    s.storage.set = (name, value) => { writes.push(name); return set(name, value); };
    await s.runtime.hydrate(); await s.advance(150);
    assert.equal(writes[0], key, 'o espelho vai antes da versao 3');
    assert.ok(writes.includes(`${key}_v3`));
    const stored = JSON.parse(s.storage.get(`${key}_v3`));
    assert.equal(stored.version, 3);
    const mirror = JSON.parse(s.storage.get(key));
    assert.equal(mirror.version, 2, 'a 0.7.x continua lendo a chave de sempre');
    assert.equal('terminals' in mirror.sessions[0], false, 'o espelho e versao 2 de verdade');
    const session = s.runtime.getSession('mac-session');
    same(session.terminals.map((terminal) => terminal.id), ['mac-session'], 'toda sessao existente fica com um terminal so');
    assert.equal(session.activeTerminalId, 'mac-session');
    if (desktop) {
      same(stored.sessions[0].terminals, [{ id: 'mac-session', title: '', customTitle: false, agent: null }]);
      assert.equal(stored.sessions[0].activeTerminalId, 'mac-session');
      assert.equal(mirror.sessions[0].id, 'mac-session');
      assert.equal(mirror.sessions[0].name, stored.sessions[0].name);
      assert.equal(mirror.sessions[0].cwd, '/fixture/mac');
    }
    assert.equal(s.storage.has(`${key}_v2`), false, 'sem copia de seguranca: o espelho a substitui');
  }
});

test('versao desconhecida do armazenamento nunca e sobrescrita', async () => {
  const future = JSON.stringify({ version: 9, sessions: [{ id: 'futura', cwd: '/fixture/futura', abas: [] }], selectedId: 'futura', recent: [] });
  const s = scenario({ alive: [{ ...mac }], storageEntries: [['cialai_terminals', future]] });
  await s.runtime.hydrate(); await s.advance(500);
  s.runtime.openSession('/fixture/nova'); await s.advance(500);
  assert.equal(s.storage.get('cialai_terminals'), future);
  assert.equal(s.storage.has('cialai_terminals_v2'), false);
  assert.equal(s.runtime.getSession('futura'), null, 'o formato desconhecido nao vira sessao');
});

test('entrada invalida do armazenamento sai sozinha e as outras sessoes abrem', async () => {
  const raw = JSON.stringify({ version: 3, selectedId: 'boa', recent: [], sessions: [
    { id: 'sem-pasta' },
    savedTabs('boa', '/fixture/boa', ['t_boa'], 't_boa'),
    { id: 'boa', cwd: '/fixture/repetida' },
    7,
    savedTabs('outra', '/fixture/outra'),
  ] });
  const s = scenario({ storageEntries: [['cialai_terminals', raw]] });
  await s.runtime.hydrate(); await settle();
  same(s.runtime.getState().sessions.map((session) => session.id), ['boa', 'outra']);
  const boa = s.runtime.getSession('boa');
  same(boa.terminals.map((terminal) => terminal.id), ['boa', 't_boa']);
  assert.equal(boa.activeTerminalId, 't_boa');
  assert.equal(s.runtime.getSession('boa').cwd, '/fixture/boa');
});

test('pty_prune leva todas as tags, inclusive as da pilha de abas fechadas, e a restauracao segue a ordem de vista', async () => {
  const store = storeV3([
    savedTabs('mac-session', '/fixture/mac', ['t_um', 't_dois'], 't_dois'),
    savedTabs('outra', '/fixture/outra', ['t_tres']),
  ], 'mac-session');
  const s = scenario({ storageEntries: [['cialai_terminals', store]] });
  // A restauracao da primeira aba fica presa enquanto a pessoa fecha outra.
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const original = s.fixture.invoke.bind(s.fixture);
  s.fixture.invoke = (cmd, args) => {
    if (cmd === 'pty_saved' && args.tag === 't_dois') { s.fixture.calls.push({ cmd, args }); return gate.then(() => null); }
    return original(cmd, args);
  };
  await s.runtime.hydrate(); await settle();
  assert.equal(await s.runtime.closeTerminal('t_um'), true);
  same(s.runtime.closedTerminals('mac-session').map((entry) => entry.id), ['t_um']);
  release(); await s.advance(100); await settle();
  const prunes = s.fixture.calls.filter((call) => call.cmd === 'pty_prune');
  assert.equal(prunes.length, 1);
  same([...prunes[0].args.keep].sort(), ['mac-session', 'outra', 't_dois', 't_tres', 't_um'].sort(), 'apagar o historico da aba fechada impediria reabrir');
  const order = s.fixture.calls.filter((call) => call.cmd === 'pty_saved').map((call) => call.args.tag);
  same(order, ['t_dois', 'outra', 'mac-session', 't_tres'], 'aba ativa da sessao aberta, ativas das outras, depois o resto');
});

test('aba nova passa session no pty_spawn e publica session, tabOrder e title; a primeira aba publica como antes', async () => {
  const s = scenario();
  await s.runtime.hydrate();
  const id = s.runtime.openSession('/fixture/mac'); await settle();
  assert.equal('session' in spawnOf(s, id), false, 'a primeira aba nunca manda session');
  const tag = s.runtime.openTerminal(id); await settle();
  assert.match(tag, /^t_[a-z0-9]+$/);
  assert.equal(spawnOf(s, tag).session, id);
  assert.equal(spawnOf(s, tag).cwd, '/fixture/mac');
  const session = s.runtime.getSession(id);
  same(session.terminals.map((terminal) => terminal.id), [id, tag]);
  assert.equal(session.activeTerminalId, tag);
  assert.equal(s.runtime.renameTerminal(tag, '  build\u0007\u202e '), true);
  await s.advance(150);
  const published = () => new Map(s.fixture.calls.filter((call) => call.cmd === 'pty_presentation').map((call) => [call.args.id, call.args.presentation]));
  const first = published().get(session.terminals[0].ptyId);
  same(Object.keys(first).sort(), ['color', 'icon', 'name', 'order', 'pinned', 'subtitle'], 'sessao de um terminal publica o mesmo de hoje');
  const tab = published().get(s.runtime.getTerminal(tag).ptyId);
  assert.equal(tab.session, id);
  assert.equal(tab.tabOrder, 1);
  assert.equal(tab.title, 'build');
  assert.equal(s.runtime.getTerminal(tag).customTitle, true);
  assert.equal(s.runtime.moveTerminal(tag, 0), true);
  same(session.terminals.map((terminal) => terminal.id), [tag, id]);
  await s.advance(150);
  assert.equal('tabOrder' in published().get(s.runtime.getTerminal(tag).ptyId), false);
  assert.equal(published().get(s.runtime.getTerminal(id).ptyId).tabOrder, 1);
  assert.equal('session' in published().get(s.runtime.getTerminal(id).ptyId), false, 'a tag igual ao id da sessao nao repete o dono');
  assert.equal(s.runtime.renameTerminal(tag, ''), true);
  assert.equal(s.runtime.getTerminal(tag).customTitle, false);
  const stored = JSON.parse(s.storage.get('cialai_terminals_v3')).sessions.find((entry) => entry.id === id);
  same(stored.terminals.map((terminal) => terminal.id), [tag, id]);
  assert.equal(stored.activeTerminalId, tag);
});

test('abrir, trocar, renomear, reordenar e fechar aba so emitem eventos com id', async () => {
  const s = scenario();
  await s.runtime.hydrate();
  const id = s.runtime.openSession('/fixture/mac'); await settle(); await s.advance(500);
  const events = [];
  s.runtime.subscribe((event) => events.push(event));
  const tag = s.runtime.openTerminal(id); await settle();
  s.runtime.activateTerminal(id);
  s.runtime.activateTerminal(tag);
  s.runtime.renameTerminal(tag, 'testes');
  s.runtime.moveTerminal(tag, 0);
  await s.runtime.closeTerminal(tag);
  await s.advance(500);
  const structural = events.filter((event) => event.type !== 'error' && event.type !== 'notify');
  assert.ok(structural.length > 0);
  same(structural.filter((event) => event.id == null).map((event) => event.type), [], 'nenhum evento sem id');
  assert.ok(structural.some((event) => event.type === 'terminals' && event.id === id));
  assert.equal(structural.some((event) => event.type === 'sessions'), false, 'a lista inteira nao redesenha');
});

test('fechar aba mata o PTY, guarda na pilha e a lapide segura o evento atrasado; reabrir retoma o agente', async () => {
  const conversation = 'ef374958-11c4-4e44-8fce-000000000abc';
  const s = scenario({ alive: [{ ...mac }] });
  await s.runtime.hydrate(); await settle();
  const session = s.runtime.getSession('mac-session');
  const tag = s.runtime.openTerminal('mac-session'); await settle();
  const ptyId = s.runtime.getTerminal(tag).ptyId;
  assert.equal(s.runtime.getTerminal(tag).status, 'running');
  assert.equal('restore' in spawnOf(s, tag), false, 'aba nova nasce limpa');
  // O Rust ainda lista o PTY por um tempo depois do kill.
  const original = s.fixture.invoke.bind(s.fixture);
  s.fixture.invoke = (cmd, args) => (cmd === 'pty_kill' ? (s.fixture.calls.push({ cmd, args }), Promise.resolve()) : original(cmd, args));
  assert.equal(await s.runtime.closeTerminal(tag), true);
  assert.ok(s.fixture.calls.some((call) => call.cmd === 'pty_kill' && call.args.id === ptyId));
  assert.equal(s.fixture.calls.some((call) => call.cmd === 'pty_forget' && call.args.tag === tag), false, 'historico e retomada ficam para reabrir');
  assert.equal(s.runtime.getTerminal(tag), null);
  same(session.terminals.map((terminal) => terminal.id), ['mac-session']);
  assert.equal(session.activeTerminalId, 'mac-session');
  same(s.runtime.closedTerminals('mac-session').map((entry) => entry.id), [tag]);
  await s.advance(3200);
  s.fixture.listeners.get('pty://exit')?.({ id: ptyId, code: 0 });
  await s.advance(3200);
  assert.equal(s.runtime.getTerminal(tag), null, 'a lista atrasada nao ressuscita a aba');
  assert.equal(session.terminals.length, 1);
  assert.equal(s.runtime.getState().sessions.length, 1, 'nem vira sessao propria');
  // O PTY some da lista; a aba volta pela pilha, com a mesma tag.
  s.fixture.alive = s.fixture.alive.filter((info) => info.id !== ptyId);
  s.fixture.invoke = original;
  await s.advance(3200);
  s.fixture.saved = { [tag]: { tag, cwd: '/fixture/mac', historyBytes: 0, resume: { agent: 'Claude Code', sessionId: conversation, command: 'fixture-only', profileKey: 'claude' } } };
  assert.equal(s.runtime.reopenClosedTerminal('mac-session'), tag);
  same(s.runtime.closedTerminals('mac-session'), []);
  assert.equal(session.activeTerminalId, tag);
  await settle();
  const back = s.runtime.getTerminal(tag);
  assert.equal(back.status, 'running');
  assert.equal(spawnOf(s, tag).session, 'mac-session');
  assert.equal(spawnOf(s, tag).restore, true, 'reabrir a aba fechada pede a conversa guardada');
  spawnOf(s, tag).onOutput.onmessage(new Uint8Array([36, 32]));
  await s.advance(10000);
  const resume = s.fixture.calls.filter((call) => call.cmd === 'pty_resume_agent' && !call.args.retry).map((call) => call.args);
  same(resume, [{ id: back.ptyId, tag, sessionId: conversation }], 'mesma chamada de retomada do Reabrir, com a tag da aba');
  assert.equal(s.runtime.reopenClosedTerminal('mac-session'), null, 'a pilha esvaziou');
});

test('reiniciar e trocar de pasta abrem o shell sem restore, com a aba desconectada ou viva', async () => {
  const conversation = 'ef374958-11c4-4e44-8fce-000000000def';
  const s = scenario({ saved: [{ id: 'lost-a', cwd: '/fixture/a', name: 'A' }, { id: 'lost-b', cwd: '/fixture/b', name: 'B' }] });
  s.fixture.saved = Object.fromEntries(['lost-a', 'lost-b'].map((tag) => [tag, { tag, cwd: '/fixture/x', cols: 80, rows: 24, historyBytes: 0,
    resume: { agent: 'Claude Code', sessionId: conversation, command: 'fixture-only', profileKey: 'claude' } }]));
  await s.runtime.hydrate(); await settle();
  assert.equal(s.runtime.getSession('lost-a').status, 'disconnected');
  assert.equal(s.runtime.getSession('lost-b').status, 'disconnected');
  await s.runtime.restart('lost-a'); await settle();
  assert.equal(s.runtime.getSession('lost-a').status, 'running');
  assert.equal('restore' in spawnOf(s, 'lost-a'), false, 'reiniciar a aba desconectada');
  await s.runtime.changeDirectory('lost-b', '/fixture/nova'); await settle();
  assert.equal(spawnOf(s, 'lost-b').cwd, '/fixture/nova');
  assert.equal('restore' in spawnOf(s, 'lost-b'), false, 'trocar a pasta da aba desconectada');
  await s.runtime.restart('lost-a'); await settle();
  await s.runtime.changeDirectory('lost-b', '/fixture/outra'); await settle();
  const spawns = s.fixture.calls.filter((call) => call.cmd === 'pty_spawn');
  assert.equal(spawns.length, 4);
  assert.equal(spawns.some((call) => 'restore' in call.args), false, 'com o shell vivo, o mesmo');
  assert.equal(s.fixture.calls.some((call) => call.cmd === 'pty_resume_agent'), false);
});

test('reiniciar a aba de um agente esquece o agente guardado, e o nome dado fica', async () => {
  const s = scenario({ saved: [{ id: 'agent-session', cwd: '/fixture/agent', name: 'Agente' }] });
  await s.runtime.hydrate(); await settle();
  await s.runtime.restart('agent-session'); await settle();
  const tag = s.runtime.openTerminal('agent-session', { agent: 'claude' }); await settle();
  s.runtime.renameTerminal(tag, 'Minha aba');
  assert.equal(s.runtime.getTerminal(tag).agent?.kind, 'claude');
  await s.runtime.restart(tag); await settle(); await s.advance(200);
  assert.equal(s.runtime.getTerminal(tag).agent, null, 'a aba reiniciada nao e mais do agente');
  const stored = JSON.parse(s.storage.get('cialai_terminals_v3') || s.storage.get('cialai_terminals'));
  const entry = stored.sessions[0].terminals.find((terminal) => terminal.id === tag);
  assert.equal(entry.agent, null, 'o agente sai do armazenamento');
  assert.equal(entry.title, 'Minha aba', 'o nome dado pela pessoa continua');
});

test('a pilha de abas fechadas guarda ate 10 e esquece o historico da que sai', async () => {
  const s = scenario();
  await s.runtime.hydrate();
  const id = s.runtime.openSession('/fixture/mac'); await settle();
  const tags = [];
  for (let i = 0; i < 12; i++) { tags.push(s.runtime.openTerminal(id)); await settle(); }
  for (const tag of tags) assert.equal(await s.runtime.closeTerminal(tag), true);
  assert.equal(s.runtime.CLOSED_TERMINALS_LIMIT, 10);
  same(s.runtime.closedTerminals(id).map((entry) => entry.id), tags.slice(2));
  same(s.fixture.calls.filter((call) => call.cmd === 'pty_forget').map((call) => call.args.tag), tags.slice(0, 2));
  // Fechar a ultima aba fecha a sessao pelo caminho de sempre, e o disco
  // esquece todas as tags dela, as da pilha inclusive.
  assert.equal(await s.runtime.closeTerminal(id), true);
  assert.equal(s.runtime.getSession(id), null);
  const forgotten = s.fixture.calls.filter((call) => call.cmd === 'pty_forget').map((call) => call.args.tag);
  for (const tag of [id, ...tags]) assert.ok(forgotten.includes(tag), tag);
});

test('adocao: com session conhecida vira aba, sem session vira sessao propria, e terminal de Broto nunca entra', async () => {
  const first = { ...mac, presentation: { name: 'Mac', subtitle: '', color: null, icon: null, pinned: false, order: 0, revision: 1 } };
  const tab = { id: 3, pid: 1003, tag: 't_aba', cwd: '/fixture/mac', cols: 80, rows: 24, session: 'mac-session',
    presentation: { name: 'Mac', subtitle: '', color: null, icon: null, pinned: false, order: 0, tabOrder: 1, title: 'build', session: 'mac-session', revision: 1 } };
  const broto = { id: 4, pid: 1004, tag: 'broto:abc', cwd: '/home/pessoa', cols: 80, rows: 24, deviceId: 'abc', brotoName: 'Servidor', session: 'mac-session' };
  const brotoTab = { id: 5, pid: 1005, tag: 't_broto', cwd: '/home/pessoa', cols: 80, rows: 24, deviceId: 'abc', session: 'broto:abc' };
  for (const alive of [[first, tab, { ...phone }, broto, brotoTab], [brotoTab, tab, broto, { ...phone }, first]]) {
    const s = scenario({ desktop: false, alive });
    await s.runtime.hydrate(); await settle();
    const sessions = s.runtime.getState().sessions;
    const owner = s.runtime.getSession('mac-session');
    assert.ok(owner, 'a sessao dona existe');
    same(owner.terminals.map((terminal) => terminal.id), ['mac-session', 't_aba'], 'abas na ordem publicada');
    assert.equal(s.runtime.getTerminal('t_aba').title, 'build');
    assert.ok(s.runtime.getSession('phone-session'), 'PTY sem session vira sessao propria');
    for (const tag of ['broto:abc', 't_broto']) {
      const found = s.runtime.findTerminal(tag);
      assert.ok(found, tag);
      assert.equal(found.session.terminals.length, 1, `${tag} fica numa sessao de um terminal`);
      assert.notEqual(found.session.id, 'mac-session');
    }
    assert.equal(sessions.length, 4);
  }
  // No computador, o PTY de uma aba que o armazenamento ainda nao conhecia
  // tambem volta para a sessao dele.
  const s = scenario({ alive: [{ ...mac }, { ...tab, presentation: undefined }], saved: [{ id: 'mac-session', cwd: '/fixture/mac' }] });
  await s.runtime.hydrate(); await settle();
  same(s.runtime.getSession('mac-session').terminals.map((terminal) => terminal.id), ['mac-session', 't_aba']);
  assert.equal(s.runtime.getState().sessions.length, 1);
});

test('revealTerminal seleciona a sessao dona e ativa a aba pela tag', async () => {
  const s = scenario({ alive: [{ ...mac }, { ...phone }] });
  await s.runtime.hydrate(); await settle();
  const tag = s.runtime.openTerminal('phone-session', { activate: false }); await settle();
  s.runtime.selectSession('mac-session');
  assert.equal(s.runtime.getSession('phone-session').activeTerminalId, 'phone-session');
  assert.equal(s.runtime.revealTerminal(tag), true);
  assert.equal(s.runtime.getState().selectedId, 'phone-session');
  assert.equal(s.runtime.getSession('phone-session').activeTerminalId, tag);
  assert.equal(s.runtime.revealTerminal('mac-session'), true);
  assert.equal(s.runtime.getState().selectedId, 'mac-session');
  assert.equal(s.runtime.revealTerminal('nao-existe'), false);
  const desktopApp = readFileSync(new URL('../src/desktop/DesktopApp.jsx', import.meta.url), 'utf8');
  assert.match(desktopApp, /onFocusSession\(\(tag\) => \{\n\s+navigate\('terminais'\);\n\s+import\('..\/terminals\/runtime\.js'\)\.then\(\(runtime\) => runtime\.revealTerminal\?\.\(tag\)\)/, 'a Barra de IA chega pela tag do terminal');
});

test('trocar de aba move o elemento e o WebGL, sem recriar o xterm', async () => {
  const s = scenario();
  await s.runtime.hydrate();
  const id = s.runtime.openSession('/fixture/mac'); await settle();
  const tag = s.runtime.openTerminal(id, { activate: false }); await settle();
  const area = host();
  s.runtime.hostTerminal(id, area); await settle();
  const first = s.runtime.getTerminal(id);
  const second = s.runtime.getTerminal(tag);
  const terms = [first.term, second.term];
  assert.ok(first.webgl);
  assert.equal(second.webgl, null, 'aba estacionada sem WebGL');
  s.runtime.activateTerminal(tag);
  assert.equal(first.webgl, null);
  assert.ok(second.webgl);
  assert.equal(second.host, area);
  assert.equal(first.host, null);
  s.runtime.activateTerminal(id);
  same([first.term, second.term], terms, 'nenhum xterm recriado');
  assert.equal(allTerminals(s).filter((terminal) => terminal.webgl).length, 1, 'WebGL so na aba a vista');
});

// Saida continua numa aba fora da vista, com N terminais e com 10 vezes N.
// Conta eventos e leituras do Rust, nunca tempo de relogio.
async function redrawCount(perSession) {
  const ids = ['um', 'dois', 'tres'];
  const alive = [];
  let pty = 0;
  ids.forEach((id) => {
    for (let i = 0; i < perSession; i++) {
      pty += 1;
      const tag = i === 0 ? id : `t_${id}_${i}`;
      alive.push({ id: pty, pid: 5000 + pty, tag, cwd: `/fixture/${id}`, cols: 80, rows: 24, ...(i ? { session: id } : {}) });
    }
  });
  const busy = alive.filter((info) => info.cwd === '/fixture/dois').at(-1);
  const s = scenario({ alive });
  s.fixture.metrics = alive.map((info) => ({ id: info.id, tag: info.tag, available: true, cpuPercent: 0, memoryBytes: 1048576, processes: 1,
    foreground: info === busy ? { pid: 9000, name: 'npm', command: 'npm run build', agent: null, stopped: false, cwd: busy.cwd } : null }));
  await s.runtime.hydrate(); await settle();
  s.runtime.selectSession('um');
  s.runtime.hostTerminal('um', host()); await settle();
  await s.advance(5000);
  assert.equal(allTerminals(s).length, ids.length * perSession);
  assert.ok(s.runtime.getTerminal(busy.tag).activity?.foreground, 'a aba ocupada tem processo em primeiro plano');
  const events = [];
  s.runtime.subscribe((event) => events.push(event));
  const before = s.fixture.calls.length;
  const channel = s.fixture.calls.filter((call) => call.cmd === 'pty_attach' && call.args.id === busy.id).at(-1).args.onOutput;
  for (let i = 0; i < 100; i++) { channel.onmessage(new Uint8Array([120])); await s.advance(50); }
  await s.advance(5000);
  const reads = {};
  s.fixture.calls.slice(before).forEach((call) => { reads[call.cmd] = (reads[call.cmd] || 0) + 1; });
  const count = (filter) => events.filter(filter).length;
  return {
    sessions: count((event) => event.type === 'sessions'),
    neighbours: count((event) => event.id != null && event.id !== 'dois' && event.id !== busy.tag && event.sessionId !== 'dois'),
    otherTabs: count((event) => event.type === 'terminal' && event.id !== busy.tag),
    ownCard: count((event) => event.type === 'activity' && event.id === 'dois'),
    ownTab: count((event) => event.type === 'terminal' && event.id === busy.tag),
    reads: { pty_list: reads.pty_list || 0, pty_metrics: reads.pty_metrics || 0, ai_usage: reads.ai_usage || 0 },
  };
}

test('saida numa aba fora da vista nao redesenha a lista nem os vizinhos, igual com N e com 10 vezes N terminais', async (t) => {
  const small = await redrawCount(1);
  const large = await redrawCount(10);
  t.diagnostic(`N=3 ${JSON.stringify(small)} 10N=30 ${JSON.stringify(large)}`);
  for (const result of [small, large]) {
    assert.equal(result.sessions, 0, 'a lista inteira nao redesenha');
    assert.equal(result.neighbours, 0, 'nenhum card ou aba vizinha redesenha');
    assert.equal(result.otherTabs, 0);
    assert.ok(result.ownCard > 0, 'o card da sessao acompanha a aba ocupada');
    // Cinco segundos de saida e mais cinco de silencio: dois por segundo da
    // saida, mais o relogio do tempo decorrido, como hoje.
    assert.ok(result.ownCard <= 25, `card redesenhou ${result.ownCard} vezes`);
  }
  same(large, small, 'o custo nao cresce com o numero de terminais');
});

/* ── som de aviso ligado ao runtime, ABA-10 ────────────────────────── */

// O runtime so diz o que aconteceu, com a vista calculada na hora; quem
// decide se toca e `alert-decision.js`, testado a parte.
const heard = (s) => s.fixture.alerts.map(({ kind, terminalId, viewed, restoring }) => `${kind} ${terminalId} ${viewed ? 'vista' : 'fora'}${restoring ? ' restaurando' : ''}`);
let turnSince = 0;
const agentAt = (tag, id, turn) => ({id, tag, pid:1000+id, available:true, cpuPercent:0.4, memoryBytes:1024, processes:3,
  foreground:{pid:2000+id, name:'claude', command:'claude', agent:'Claude Code', stopped:false, cwd:'/fixture/mac'},
  agent:'Claude Code', agentProfile:'claude', agentConfigDir:'/fixture/.claude', agentProfileName:null, shellCwd:'/fixture/mac',
  agentTurn: turn ? {state:turn, sinceMs:++turnSince} : null, outputAgeMs:120});
const shellAt = (tag, id, job) => ({id, tag, pid:1000+id, available:true, cpuPercent:0, memoryBytes:1024, processes:job ? 2 : 1,
  foreground: job ? {pid:3000+id, name:'cargo', command:'cargo build', agent:null, stopped:false, cwd:'/fixture'} : null,
  agent:null, shellCwd:'/fixture', agentTurn:null, outputAgeMs:100});

test('a janela na frente sem tecla nem clique por 180 s deixa de contar como vista, e o primeiro gesto volta, ABA-18', async () => {
  const s = scenario({desktop:true, alive:[{...mac}]});
  s.fixture.metrics = [agentAt(mac.tag, 1, 'busy')];
  await s.runtime.hydrate(); await settle();
  s.runtime.viewMounted(true);
  s.runtime.selectSession(mac.tag);
  s.runtime.hostTerminal(mac.tag, host());
  await s.advance(2500);
  const terminal = s.runtime.getTerminal(mac.tag);
  assert.equal(s.runtime.isViewed(terminal), true, 'logo depois de abrir, a pessoa está ali');
  s.fire('keydown');
  await s.advance(179_000);
  assert.equal(s.runtime.isViewed(terminal), true, 'com 179 s sem gesto ainda está à vista');
  await s.advance(2_000);
  assert.equal(s.runtime.isViewed(terminal), false, 'com 181 s sem gesto a pessoa saiu');
  s.fire('pointerdown');
  assert.equal(s.runtime.isViewed(terminal), true, 'o primeiro clique volta a contar como vista');
});

test('o som nasce na mudanca de turno de cada aba e a aba de tras da sessao a vista toca', async () => {
  const s = scenario({desktop:true, alive:[{...mac}]});
  s.fixture.metrics = [agentAt(mac.tag, 1, 'busy')];
  await s.runtime.hydrate(); await settle();
  s.runtime.viewMounted(true);
  s.runtime.selectSession(mac.tag);
  s.runtime.hostTerminal(mac.tag, host());
  await s.advance(2500);
  same(heard(s), [], 'a primeira leitura do turno nao toca');

  const tab = s.runtime.openTerminal(mac.tag); await settle();
  const first = s.runtime.getTerminal(mac.tag);
  const second = s.runtime.getTerminal(tab);
  assert.equal(s.runtime.isViewed(second), true, 'a aba ativa da sessao escolhida esta a vista');
  assert.equal(s.runtime.isViewed(first), false, 'a outra aba da mesma sessao esta fora da vista');

  // A aba nova ja chega pedindo aprovacao: primeira leitura, sem som.
  s.fixture.metrics = [agentAt(mac.tag, 1, 'done'), agentAt(tab, second.ptyId, 'waiting')];
  await s.advance(2000);
  same(heard(s), [`delivered ${mac.tag} fora`], 'turno entregue na aba de tras toca, a primeira leitura da aba nova nao');
  assert.equal(terminalState(first), 'fresh', 'card, chip e sino mostram a resposta nova pelo mesmo ponto');

  s.fixture.metrics = [agentAt(mac.tag, 1, 'done'), agentAt(tab, second.ptyId, 'busy')];
  await s.advance(2000);
  s.fixture.metrics = [agentAt(mac.tag, 1, 'done'), agentAt(tab, second.ptyId, 'waiting')];
  await s.advance(2000);
  same(heard(s).slice(1), [`working ${tab} vista`, `approval ${tab} vista`], 'pedido de aprovacao segue para a decisao com a aba a vista');
  assert.equal(terminalState(second), 'approval');

  // Do pedido e da entrega de volta ao trabalho nasce o comecou a trabalhar,
  // ABA-14. Desligado por padrao, quem cala e a decisao, testada a parte.
  s.fixture.metrics = [agentAt(mac.tag, 1, 'busy'), agentAt(tab, second.ptyId, 'busy')];
  await s.advance(2000);
  same(heard(s).slice(3), [`working ${mac.tag} fora`, `working ${tab} vista`]);

  // Durante o replay do historico a mudanca chega marcada como restauracao.
  second.outputChannel.onmessage({type:'replay', offset:0, length:4});
  s.fixture.metrics = [agentAt(mac.tag, 1, 'busy'), agentAt(tab, second.ptyId, 'done')];
  await s.advance(2000);
  same(heard(s).slice(5), [`delivered ${tab} vista restaurando`]);
  second.outputChannel.onmessage(new Uint8Array([104,105,104,105]));
  await settle();
});

test('a queda da ponte zera o turno e a volta dela nao toca', async () => {
  const one = {...mac, view:{id:1,owner:'local',leaseId:1,revision:1,cols:120,rows:32}};
  const s = scenario({desktop:false, alive:[one]});
  s.fixture.metrics = [agentAt(mac.tag, 1, 'busy')];
  await s.runtime.hydrate(); await s.advance(400); await settle();
  s.fixture.remoteState = {status:'reconnecting', features:[]};
  s.fixture.remoteListener({status:'reconnecting'}); await settle();
  s.fixture.metrics = [agentAt(mac.tag, 1, 'waiting')];
  s.fixture.remoteState = {status:'connected', features:['terminal-mobile-v1']};
  s.fixture.remoteListener({status:'connected'}); await settle();
  await s.advance(3200); await settle();
  assert.equal(terminalState(s.runtime.getTerminal(mac.tag)), 'approval', 'o card mostra o pedido');
  same(heard(s), [], 'o estado que ja existia antes da volta nao e mudanca');
});

test('trabalho longo, erro de saida e falha ao abrir tocam; sino e OSC vao para a decisao; trabalho curto e morte pedida nao', async () => {
  const s = scenario({desktop:true, alive:[{...mac}, {...phone}]});
  s.fixture.metrics = [shellAt(mac.tag, 1, false), shellAt(phone.tag, 2, false)];
  await s.runtime.hydrate(); await settle();
  // A tela fica na outra sessao: o terminal de mac-session esta fora da vista.
  s.runtime.viewMounted(true);
  s.runtime.selectSession(phone.tag);
  s.runtime.hostTerminal(phone.tag, host());
  await s.advance(2500);
  const terminal = s.runtime.getTerminal(mac.tag);
  assert.equal(s.runtime.isViewed(terminal), false);

  s.fixture.metrics = [shellAt(mac.tag, 1, true), shellAt(phone.tag, 2, false)];
  await s.advance(2000);
  s.fixture.metrics = [shellAt(mac.tag, 1, false), shellAt(phone.tag, 2, false)];
  await s.advance(2000);
  same(heard(s), [], 'trabalho de menos de 4 s nao toca');
  assert.equal(terminal.attention, null);

  s.fixture.metrics = [shellAt(mac.tag, 1, true), shellAt(phone.tag, 2, false)];
  await s.advance(6000);
  s.fixture.metrics = [shellAt(mac.tag, 1, false), shellAt(phone.tag, 2, false)];
  await s.advance(2000);
  assert.equal(terminal.attention?.kind, 'finished', 'o card mostra o fim pelo mesmo ponto');
  assert.equal(terminalState(terminal), 'fresh');
  same(heard(s), [`delivered ${mac.tag} fora`]);

  terminal.term.bell();
  terminal.term.osc[9]('9;pronto');
  terminal.term.osc[777]('notify;Claude;pronto');
  assert.equal(terminal.attention?.kind, 'notify', 'sino e OSC seguem marcando o card');
  // Sem agente no terminal, sino e aviso vao na hora para a decisao, que os
  // cala por padrao, ABA-14.
  same(heard(s).slice(1), [`bell ${mac.tag} fora`, `notify ${mac.tag} fora`, `notify ${mac.tag} fora`]);

  // Fechar, reiniciar ou trocar de pasta mata o PTY de proposito. O fim pode
  // chegar pelo canal antes da resposta do pty_kill; nao e erro do programa.
  const other = s.runtime.getTerminal(phone.tag);
  const restarting = s.runtime.restart(phone.tag);
  other.outputChannel.onmessage({type:'exit', code:-1, signal:'SIGTERM'});
  await restarting; await settle();
  same(heard(s).length, 4, 'morte pedida nao toca');

  // O Rust tira a sessao da lista antes de avisar o fim.
  s.fixture.alive = s.fixture.alive.filter((item) => item.id !== 1);
  s.fixture.listeners.get('pty://exit')({id:1, code:2}); await s.advance(500);
  assert.equal(terminal.status, 'exited');
  assert.equal(terminal.attention?.kind, 'error', 'o card mostra o erro pelo mesmo ponto');
  assert.equal(terminalState(terminal), 'error');
  same(heard(s).slice(4), [`error ${mac.tag} fora`], 'saida com codigo diferente de zero toca');

  const invoke = s.fixture.invoke;
  s.fixture.invoke = async function (cmd, args) {
    if (cmd === 'pty_spawn') throw new Error('sem shell');
    return invoke.call(this, cmd, args);
  };
  const opened = s.runtime.openSession('/fixture/novo'); await settle();
  const failed = s.runtime.getTerminal(opened);
  assert.equal(failed.status, 'error');
  same(heard(s).slice(5), [`error ${opened} ${s.runtime.isViewed(failed) ? 'vista' : 'fora'}`], 'falha ao abrir o shell toca');
});

test('sino de terminal com agente espera uma leitura de turno, ABA-14', async () => {
  const s = scenario({desktop:true, alive:[{...mac}, {...phone}]});
  s.fixture.metrics = [agentAt(mac.tag, 1, 'busy'), shellAt(phone.tag, 2, false)];
  await s.runtime.hydrate(); await settle();
  s.runtime.viewMounted(true);
  s.runtime.selectSession(phone.tag);
  s.runtime.hostTerminal(phone.tag, host());
  await s.advance(2500);
  const terminal = s.runtime.getTerminal(mac.tag);
  terminal.term.bell();
  same(heard(s), [], 'o sino do agente nao vai na hora');
  assert.equal(terminal.attention?.kind, 'bell', 'o card marca na hora');
  await s.advance(2600);
  same(heard(s), [`bell ${mac.tag} fora`], 'depois de 2,5 s vai para a decisao, que aplica a regra dos 5 s');
});

test('terminal em uso que cai so avisa se seguir caido depois de 5 s, ABA-14', async () => {
  const s = scenario({desktop:true, alive:[{...mac}, {...phone}]});
  s.fixture.metrics = [shellAt(mac.tag, 1, false), shellAt(phone.tag, 2, false)];
  await s.runtime.hydrate(); await settle();
  s.runtime.viewMounted(true);
  s.runtime.selectSession(phone.tag);
  s.runtime.hostTerminal(phone.tag, host());
  await s.advance(2500);
  const terminal = s.runtime.getTerminal(mac.tag);
  assert.equal(terminal.status, 'running');
  s.fixture.remoteState = {status:'reconnecting', features:[]};
  terminal.outputChannel.onmessage({type:'detached'});
  assert.equal(terminal.status, 'disconnected');
  await s.advance(4900);
  same(heard(s), [], 'antes de 5 s nada');
  await s.advance(200);
  same(heard(s), [`disconnected ${mac.tag} fora`], 'seguiu caido: vai para a decisao');
});

test('no celular a sessao escolhida so fica a vista com a tela do terminal aberta', async () => {
  const one = {...mac, view:{id:1,owner:'local',leaseId:1,revision:1,cols:120,rows:32}};
  const s = scenario({desktop:false, alive:[one]});
  s.fixture.metrics = [agentAt(mac.tag, 1, 'busy')];
  await s.runtime.hydrate(); await s.advance(400); await settle();
  s.runtime.viewMounted(true);
  s.runtime.selectSession(mac.tag);
  const terminal = s.runtime.getTerminal(mac.tag);
  const session = s.runtime.getSession(mac.tag);
  assert.equal(s.runtime.isViewed(terminal), false, 'escolhida, mas a lista ainda esta na tela');
  assert.equal(s.runtime.isViewed(session), false);

  s.runtime.hostTerminal(mac.tag, host()); await settle();
  assert.equal(s.runtime.isViewed(terminal), true, 'a tela do terminal aberta conta como vista');
  assert.equal(s.runtime.isViewed(session), true);

  s.runtime.releaseTerminal(mac.tag); await settle();
  assert.equal(s.runtime.getState().selectedId, mac.tag, 'voltar para a lista mantem a escolha');
  assert.equal(s.runtime.isViewed(terminal), false, 'de volta na lista, nada esta a vista');

  terminal.term.bell();
  assert.equal(terminal.attention?.kind, 'bell', 'na lista o sino marca o card em vez de sumir');
  // A tela de Terminais montou depois da primeira amostra: a proxima vem no
  // ritmo de oculta, 6 s depois.
  s.fixture.metrics = [agentAt(mac.tag, 1, 'waiting')];
  await s.advance(6500); await settle();
  same(heard(s), [`bell ${mac.tag} fora`, `approval ${mac.tag} fora`], 'o pedido feito com a lista na tela segue como fora da vista; o sino vai para a decisao, que o cala no celular');

  s.runtime.hostTerminal(mac.tag, host()); await settle();
  assert.equal(terminal.attention, null, 'abrir a tela do terminal limpa a atencao');
});

/* ── armazenamento que nao se le por inteiro nao apaga historico ──── */

const prunes = (s) => s.fixture.calls.filter((call) => call.cmd === 'pty_prune');
const openAndPrune = async (storageEntries) => {
  const s = scenario({ storageEntries });
  const before = new Map(s.storage);
  await s.runtime.hydrate(); await settle(); await s.advance(5000); await settle();
  return { s, before };
};

test('armazenamento de versao desconhecida, em qualquer chave, nao manda pty_prune nem e regravado', async () => {
  const future = JSON.stringify({ version: 4, sessions: [{ id: 's_a', cwd: '/fixture/a', tabs: [{ id: 's_a' }, { id: 't_b' }] }], selectedId: 's_a' });
  const valid = storeV3([savedTabs('s_a', '/fixture/a', ['t_b'])]);
  for (const storageEntries of [
    [['cialai_terminals', future]],
    [['cialai_terminals_v3', future]],
    [['cialai_terminals_v3', valid], ['cialai_terminals', future]],
    [['cialai_terminals_v3', JSON.stringify({ version: 2, sessions: [] })]],
  ]) {
    const { s, before } = await openAndPrune(storageEntries);
    same(prunes(s), [], `sem prune: ${storageEntries.map(([key]) => key).join(' e ')}`);
    s.runtime.openSession('/fixture/nova'); await s.advance(500);
    for (const [key, value] of before) assert.equal(s.storage.get(key), value, `${key} mantido`);
    assert.equal(s.storage.size, before.size, 'nenhuma chave nova');
  }
});

test('texto ilegivel ou entrada descartada no armazenamento nao manda pty_prune', async () => {
  const valid = storeV3([savedTabs('s_a', '/fixture/a', ['t_b'])]);
  const v2 = JSON.stringify({ version: 2, sessions: [{ id: 's_a', cwd: '/fixture/a' }], selectedId: 's_a', recent: [] });
  for (const storageEntries of [
    [['cialai_terminals', '{"version":2,']],
    [['cialai_terminals', '[1,2]']],
    [['cialai_terminals', '{"sessoes":[]}']],
    [['cialai_terminals_v3', '{quebrado'], ['cialai_terminals', v2]],
    [['cialai_terminals_v3', valid], ['cialai_terminals', '{quebrado']],
    [['cialai_terminals_v3', storeV3([savedTabs('s_a', '/fixture/a'), { id: 'sem-pasta' }])]],
    [['cialai_terminals', JSON.stringify({ version: 2, sessions: [{ id: 's_a', cwd: '/fixture/a' }, { id: 'sem-pasta' }], recent: [] })]],
  ]) {
    const { s } = await openAndPrune(storageEntries);
    same(prunes(s), [], `sem prune: ${JSON.stringify(storageEntries).slice(0, 120)}`);
  }
  // O texto quebrado da versao 3 cede ao espelho, e as sessoes dele abrem.
  const { s } = await openAndPrune([['cialai_terminals_v3', '{quebrado'], ['cialai_terminals', v2]]);
  assert.ok(s.runtime.getSession('s_a'));
});

test('armazenamento lido por inteiro continua mandando pty_prune com todas as tags', async () => {
  for (const storageEntries of [
    [['cialai_terminals', JSON.stringify({ version: 2, sessions: [{ id: 's_a', cwd: '/fixture/a' }], selectedId: 's_a', recent: [] })]],
    [],
  ]) {
    const { s } = await openAndPrune(storageEntries);
    assert.equal(prunes(s).length, 1);
  }
  // Depois da primeira gravacao, a abertura seguinte le as duas chaves.
  const first = await openAndPrune([['cialai_terminals', storeV3([savedTabs('s_a', '/fixture/a', ['t_b'])])]]);
  const tag = first.s.runtime.openTerminal('s_a'); await settle(); await first.s.advance(500);
  const { s } = await openAndPrune([...first.s.storage]);
  same([...prunes(s)[0].args.keep].sort(), ['s_a', 't_b', tag].sort());
});

/* ── a 0.7.x abre o espelho, e a volta para a 0.8 reconcilia ─────── */

// A 0.7.x le a versao 2, grava so `version`, `sessions`, `selectedId` e
// `recent`, e cada sessao com os campos dela, nesta ordem. A conta abaixo e a
// mesma de `runtime.js` da 0.7.3; o roteiro com o runtime da 0.7.3 de verdade
// roda fora do repositorio e esta no relatorio da correcao.
const FIELDS_07 = ['id', 'cwd', 'name', 'customName', 'subtitle', 'color', 'icon', 'pinned', 'collapsed', 'createdAt', 'editor', 'explorer', 'browser', 'docgraph'];
const as07 = (mirror, change = (store) => store) => {
  const parsed = JSON.parse(mirror);
  const store = change({ version: 2, sessions: parsed.sessions, selectedId: parsed.selectedId, recent: parsed.recent });
  store.sessions = store.sessions.map((session) => Object.fromEntries(FIELDS_07.filter((field) => field in session).map((field) => [field, session[field]])));
  return JSON.stringify(store);
};

test('o espelho e a versao 2 que a 0.7.x gravaria, com cada sessao e a primeira aba', async () => {
  const s = scenario({ storageEntries: [] });
  await s.runtime.hydrate();
  const a = s.runtime.openSession('/fixture/a'); await settle();
  const extra = s.runtime.openTerminal(a); await settle();
  const b = s.runtime.openSession('/fixture/b'); await settle();
  const onlyTab = s.runtime.openTerminal(b); await settle();
  // A primeira aba da sessao b fecha: a sessao leva para a 0.7.x a que ficou.
  await s.runtime.closeTerminal(b); await s.advance(500);
  const mirror = s.storage.get('cialai_terminals');
  assert.equal(as07(mirror), mirror, 'uma 0.7.x que abre e grava sem mudar nada deixa o espelho igual');
  const parsed = JSON.parse(mirror);
  same(parsed.sessions.map((session) => session.id), [a, onlyTab]);
  assert.equal(parsed.version, 2);
  const stored = JSON.parse(s.storage.get('cialai_terminals_v3'));
  same(stored.sessions.map((session) => session.terminals.map((terminal) => terminal.id)), [[a, extra], [onlyTab]]);
  assert.equal(typeof stored.mirror, 'string');
});

test('voltar da 0.7.x reconcilia: sessao fechada la sai, sessao nova entra com uma aba e a que ficou mantem as abas', async () => {
  const first = scenario({ storageEntries: [] });
  await first.runtime.hydrate();
  const a = first.runtime.openSession('/fixture/a'); await settle();
  const tabA = first.runtime.openTerminal(a); await settle();
  const b = first.runtime.openSession('/fixture/b'); await settle();
  const c = first.runtime.openSession('/fixture/c'); await settle();
  const tabC = first.runtime.openTerminal(c); await settle();
  first.runtime.renameTerminal(tabA, 'build');
  await first.advance(500);
  // Na 0.7.x a pessoa fecha b, renomeia a, abre d e seleciona d.
  const storage = new Map(first.storage);
  storage.set('cialai_terminals', as07(storage.get('cialai_terminals'), (store) => {
    store.sessions = store.sessions.filter((session) => session.id !== b);
    store.sessions.find((session) => session.id === a).name = 'renomeada';
    store.sessions.push({ id: 's_da07', cwd: '/fixture/d', name: 'd' });
    store.selectedId = 's_da07';
    store.recent = ['/fixture/d'];
    return store;
  }));
  const s = scenario({ storageEntries: [...storage] });
  await s.runtime.hydrate(); await settle(); await s.advance(500);
  same(s.runtime.getState().sessions.map((session) => [session.id, session.terminals.map((terminal) => terminal.id)]),
    [[a, [a, tabA]], [c, [c, tabC]], ['s_da07', ['s_da07']]]);
  assert.equal(s.runtime.getSession(a).name, 'renomeada', 'o que mudou na 0.7.x vale');
  assert.equal(s.runtime.getTerminal(tabA).title, 'build', 'as abas que ficaram seguem iguais');
  assert.equal(s.runtime.getState().selectedId, 's_da07');
  same(s.runtime.getRecent(), ['/fixture/d']);
  assert.equal(s.runtime.getSession(b), null, 'fechada na 0.7.x');
  // A reconciliacao grava as duas chaves de novo, e a abertura seguinte nao
  // reconcilia outra vez.
  const again = scenario({ storageEntries: [...s.storage] });
  await again.runtime.hydrate(); await settle();
  same(again.runtime.getState().sessions.map((session) => session.terminals.length), [2, 2, 1]);
  assert.equal(prunes(again).length, 1);
});

test('gravacao interrompida entre o espelho e a versao 3 nao perde sessao', async () => {
  const s = scenario({ storageEntries: [] });
  await s.runtime.hydrate();
  const a = s.runtime.openSession('/fixture/a'); await settle(); await s.advance(500);
  const old = s.storage.get('cialai_terminals_v3');
  const b = s.runtime.openSession('/fixture/b'); await settle(); await s.advance(500);
  // O espelho novo chegou; a versao 3 ficou na de antes.
  const next = scenario({ storageEntries: [['cialai_terminals', s.storage.get('cialai_terminals')], ['cialai_terminals_v3', old]] });
  await next.runtime.hydrate(); await settle();
  same(next.runtime.getState().sessions.map((session) => session.id), [a, b]);
});

test('a versao 3 gravada na chave de antes, por uma compilacao de teste, migra para a chave nova', async () => {
  const legacy = storeV3([savedTabs('s_a', '/fixture/a', ['t_b'], 't_b')]);
  const s = scenario({ storageEntries: [['cialai_terminals', legacy]] });
  await s.runtime.hydrate(); await settle(); await s.advance(500);
  same(s.runtime.getSession('s_a').terminals.map((terminal) => terminal.id), ['s_a', 't_b']);
  assert.equal(JSON.parse(s.storage.get('cialai_terminals')).version, 2);
  assert.equal(JSON.parse(s.storage.get('cialai_terminals_v3')).sessions[0].activeTerminalId, 't_b');
});

/* ── fechar aba ou sessao em outro cliente nao e falha ────────────── */

test('aba fechada em outro cliente sai da faixa sem som, sem erro e vai para a pilha com lapide', async () => {
  const s = scenario();
  await s.runtime.hydrate(); await settle();
  const id = s.runtime.openSession('/fixture/a'); await settle();
  const tag = s.runtime.openTerminal(id); await settle();
  s.runtime.activateTerminal(id); await settle(); await s.advance(6000); await settle();
  const session = s.runtime.getSession(id);
  const ptyId = s.runtime.getTerminal(tag).ptyId;
  // O celular fecha a aba: o Rust mata o PTY e avisa todos que a morte foi pedida.
  const channel = spawnOf(s, tag).onOutput;
  channel.onmessage({ type: 'exit', code: 1, signal: 'Hangup: 1', early: false, requested: true });
  await settle();
  // O Rust ainda lista o PTY por um instante.
  await s.advance(3200);
  s.fixture.alive = s.fixture.alive.filter((info) => info.id !== ptyId);
  await s.advance(6000); await settle();
  same(s.fixture.alerts, [], 'nada toca');
  same(session.terminals.map((terminal) => terminal.id), [id], 'a aba saiu da faixa');
  same(s.runtime.closedTerminals(id).map((entry) => entry.id), [tag], 'e pode voltar');
  assert.equal(s.runtime.getTerminal(tag), null, 'a lista atrasada nao a ressuscita');
  assert.equal(terminalState(s.runtime.getTerminal(id)), 'idle');
  assert.equal(s.fixture.calls.some((call) => call.cmd === 'pty_forget' && call.args.tag === tag), false, 'historico mantido para reabrir');
});

test('aba estacionada no celular fechada no computador sai pelo evento global com requested', async () => {
  const first = { ...mac, view: { id: 1, owner: 'local', leaseId: 1, revision: 1, cols: 120, rows: 32 } };
  const tab = { id: 3, pid: 1003, tag: 't_aba', cwd: '/fixture/mac', cols: 80, rows: 24, session: 'mac-session',
    presentation: { name: 'Mac', subtitle: '', color: null, icon: null, pinned: false, order: 0, tabOrder: 1, session: 'mac-session', revision: 1 } };
  const s = scenario({ desktop: false, alive: [first, tab] });
  await s.runtime.hydrate(); await settle();
  const session = s.runtime.getSession('mac-session');
  same(session.terminals.map((terminal) => terminal.id), ['mac-session', 't_aba']);
  s.fixture.alive = s.fixture.alive.filter((info) => info.id !== 3);
  s.fixture.listeners.get('pty://exit')({ id: 3, code: 1, signal: 'Hangup: 1', requested: true });
  await s.advance(500); await settle();
  same(session.terminals.map((terminal) => terminal.id), ['mac-session']);
  same(s.runtime.closedTerminals('mac-session').map((entry) => entry.id), ['t_aba']);
  same(s.fixture.alerts, []);
  // O computador reabre a aba: ela volta para a posicao dela e sai da pilha.
  s.fixture.alive.push({ ...tab, id: 4, pid: 1004 });
  await s.advance(3200); await settle();
  same(session.terminals.map((terminal) => terminal.id), ['mac-session', 't_aba']);
  same(s.runtime.closedTerminals('mac-session'), []);
});

test('sessao fechada em outro cliente fica encerrada como na 0.7.3, sem cara de erro, sem som e fora do retrato', async () => {
  for (const via of ['canal', 'evento']) {
    const s = scenario({ alive: [{ ...mac }] });
    await s.runtime.hydrate(); await settle(); await s.advance(3000);
    const terminal = s.runtime.getTerminal(mac.tag);
    s.fixture.alive = [];
    if (via === 'canal') terminal.outputChannel.onmessage({ type: 'exit', code: 1, signal: 'Hangup: 1', requested: true });
    else s.fixture.listeners.get('pty://exit')({ id: mac.id, code: 1, signal: 'Hangup: 1', requested: true });
    await s.advance(6000); await settle();
    const session = s.runtime.getSession(mac.tag);
    assert.ok(session, `${via}: o card fica`);
    assert.equal(terminal.status, 'exited');
    assert.equal(terminal.exitCode, 0, 'morte pedida e fim normal');
    assert.equal(terminal.exitRequested, true);
    assert.equal(terminal.attention, null, 'sem atencao');
    assert.equal(terminalState(terminal), 'idle', 'nem erro nem resposta nova');
    assert.equal(s.runtime.describe(terminal).tone, 'muted');
    same(s.fixture.alerts, [], `${via}: nada toca`);
  }
  // Sem a marca, codigo diferente de zero continua erro e toca.
  const s = scenario({ alive: [{ ...mac }] });
  await s.runtime.hydrate(); await settle(); await s.advance(3000);
  const terminal = s.runtime.getTerminal(mac.tag);
  s.fixture.alive = [];
  terminal.outputChannel.onmessage({ type: 'exit', code: 1, signal: null });
  await settle();
  assert.equal(terminalState(terminal), 'error');
  assert.equal(s.fixture.alerts.length, 1);
});

// Na troca de sessão o WKWebView mede o painel uma coluna mais estreito antes
// de assentar. O shell vivo que volta à tela não recebe essa medida de
// passagem: o PTY só vê a medida que assentou, e só quando ela mudou. Desde a
// COR-3 a espera conta quadros depois do encaixe, com uma rede de segurança
// de 1 s quando nenhum encaixe vem.
test('a live shell back on screen sends only the settled size to its PTY', async () => {
  const s = scenario();
  await s.runtime.hydrate(); await settle();
  const one = s.runtime.openSession('/fixture/um'); await settle();
  const two = s.runtime.openSession('/fixture/dois'); await settle();
  await s.advance(500);
  const shell = s.runtime.getTerminal(one);
  assert.equal(shell.status, 'running');
  const show = async (id) => { s.runtime.hostTerminal(id, host()); await settle(); };
  await show(one); await s.advance(500);
  await show(two); await s.advance(500);
  const resizes = () => s.fixture.calls.filter(call => call.cmd === 'pty_resize' && call.args.id === shell.ptyId).map(call => call.args);
  const before = resizes().length;
  const { cols, rows } = shell.term;
  for (let round = 0; round < 5; round += 1) {
    await show(one);
    shell.term.resize(cols - 1, rows); shell.term.resize(cols, rows);
    await s.advance(500);
    await show(two); await s.advance(500);
  }
  assert.equal(resizes().length, before, 'cinco voltas à tela com medida de passagem não vão ao PTY');
  await show(one);
  shell.term.resize(cols - 10, rows);
  assert.equal(resizes().length, before, 'a medida espera assentar');
  await s.advance(500);
  assert.equal(resizes().length, before, 'sem encaixe, a espera vai até a rede de segurança');
  await s.advance(600);
  assert.equal(JSON.stringify(resizes().slice(before)), JSON.stringify([{ id: shell.ptyId, cols: cols - 10, rows }]), 'a medida que mudou de verdade chega ao PTY');
  shell.term.resize(cols, rows);
  assert.equal(JSON.stringify(resizes().slice(before).at(-1)), JSON.stringify({ id: shell.ptyId, cols, rows }), 'fora do prazo o redimensionamento vai na hora');
});

// COR-3: no WebKitGTK sem GPU o primeiro quadro e o encaixe chegam depois dos
// 200 ms que a 0.8.0 esperava, e a medida de passagem ia ao shell antes da
// final. A espera conta quadros depois do encaixe: a medida que volta igual à
// do PTY não vai, e a que mudou vai uma vez só.
test('um encaixe lento depois de voltar à tela não manda a medida de passagem ao PTY, COR-3', async () => {
  const s = scenario();
  await s.runtime.hydrate(); await settle();
  const one = s.runtime.openSession('/fixture/um'); await settle();
  const two = s.runtime.openSession('/fixture/dois'); await settle();
  await s.advance(500);
  const shell = s.runtime.getTerminal(one);
  const show = async (id) => { s.runtime.hostTerminal(id, host()); await settle(); };
  const resizes = () => s.fixture.calls.filter(call => call.cmd === 'pty_resize' && call.args.id === shell.ptyId).map(call => call.args);
  s.fixture.fitSize = { cols: 80, rows: 24 };
  await show(one); s.runtime.fitAndResize(one); await s.advance(500);
  assert.equal(JSON.stringify(resizes().at(-1)), JSON.stringify({ id: shell.ptyId, cols: 80, rows: 24 }), 'a primeira exibição leva a medida do painel');
  await show(two); await s.advance(500);
  const before = resizes().length;
  for (let round = 0; round < 3; round += 1) {
    s.fixture.fitSize = { cols: 77, rows: 24 };
    await show(one);
    await s.advance(300);
    s.fixture.fitSize = { cols: 80, rows: 24 };
    s.runtime.fitAndResize(one);
    await s.advance(300);
    await show(two); await s.advance(500);
  }
  assert.equal(resizes().length, before, 'três voltas com encaixe lento não mandam nada: a medida final é a que o PTY já tem');
  s.fixture.fitSize = { cols: 90, rows: 24 };
  await show(one);
  s.runtime.fitAndResize(one);
  await s.advance(300);
  assert.equal(JSON.stringify(resizes().slice(before)), JSON.stringify([{ id: shell.ptyId, cols: 90, rows: 24 }]), 'a janela mudou com o shell fora da tela: uma medida, a final');
});
