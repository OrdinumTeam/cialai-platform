// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const workflow = readFileSync(`${root}/.github/workflows/ci.yml`, 'utf8');

for (const runner of ['ubuntu-22.04', 'windows-2022', 'macos-15']) {
  assert.match(workflow, new RegExp(`\\b${runner.replaceAll('.', '\\.')}\\b`), `runner ausente: ${runner}`);
}

for (const dependency of [
  'libwebkit2gtk-4.1-dev',
  'libgtk-3-dev',
  'libayatana-appindicator3-dev',
  'librsvg2-dev',
  'patchelf',
  'libxdo-dev',
  'libssl-dev',
  'zsh',
  'gstreamer1.0-plugins-base',
  'gstreamer1.0-plugins-good',
  'gstreamer1.0-pulseaudio',
  'gstreamer1.0-alsa',
]) {
  assert.ok(workflow.includes(dependency), `dependência Linux ausente: ${dependency}`);
}

// O AppImage leva só os plugins do GStreamer de gstreamer-plugins.mjs: a pasta é preparada antes do bundle Linux.
const stageGstreamer = 'node tools/release/gstreamer-plugins.mjs --stage "$RUNNER_TEMP/gstreamer" >> "$GITHUB_ENV"';
assert.ok(
  workflow.includes(stageGstreamer) && workflow.indexOf(stageGstreamer) < workflow.indexOf('- name: Criar bundle sem assinatura no Linux'),
  'os plugins do GStreamer são preparados antes do bundle Linux',
);

for (const required of [
  'actions/setup-node@v4',
  'dtolnay/rust-toolchain@master',
  'toolchain: 1.98.1',
  'actions/setup-go@v5',
  'CARGO_BUILD_JOBS: 2',
  'npm ci',
  'actions/cache@v4',
  'path: packages/tunnel-core/build/tor/downloads',
  "hashFiles('tools/fetch-tor.mjs')",
  'npm run sidecar --workspace @cialai/desktop',
  'npm test',
  'npm run check:text',
  'npm ci --prefix tools/browser',
  'playwright/cli.js install --with-deps chromium',
  'npm run test:browser',
  'npm run check:performance',
  'git worktree add --detach "$RUNNER_TEMP/perf-main" FETCH_HEAD',
  'npm run check:performance -- --comparar "$RUNNER_TEMP/perf-main/apps/desktop/dist"',
  'npm run build --workspace @cialai/desktop -- --config src-tauri/tauri.ci.conf.json',
  'node tools/release/fix-appimage.mjs apps/desktop/src-tauri/target/release/bundle/appimage/*.AppImage',
  'actions/upload-artifact@v4',
  'if-no-files-found: error',
  'bundle/dmg/*.dmg',
  'bundle/appimage/*.AppImage',
  'bundle/deb/*.deb',
  'bundle/rpm/*.rpm',
  'bundle/nsis/*.exe',
  'bundle/msi/*.msi',
]) {
  assert.ok(workflow.includes(required), `passo da matriz ausente: ${required}`);
}

// O orçamento de desempenho mede o build de produção e precisa do Chromium,
// então vem depois dos checks de navegador, que preparam os dois.
assert.ok(
  workflow.indexOf('npm run test:browser') < workflow.indexOf('npm run check:performance'),
  'o orçamento de desempenho precisa rodar depois dos checks de navegador',
);
// No runner a medida absoluta depende da máquina sorteada; o orçamento compara
// com a main construída ao lado, e o worktree dela sai antes do bundle.
assert.ok(
  workflow.indexOf('git worktree add --detach') < workflow.indexOf('npm run check:performance')
    && workflow.indexOf('npm run check:performance') < workflow.indexOf('git worktree remove --force')
    && workflow.indexOf('git worktree remove --force') < workflow.indexOf('fix-appimage.mjs'),
  'o build da main vem antes do orçamento e sai antes do bundle',
);
assert.ok(
  workflow.indexOf('path: packages/tunnel-core/build/tor/downloads') < workflow.indexOf('npm run sidecar --workspace @cialai/desktop'),
  'o cache do Tor precisa vir antes do sidecar local, que prepara resources/tor',
);
assert.ok(
  workflow.indexOf('npm run sidecar --workspace @cialai/desktop') < workflow.indexOf('npm test'),
  'o sidecar deve ser compilado antes da suíte',
);
assert.ok(
  workflow.indexOf('npm test') < workflow.indexOf('npm run build --workspace @cialai/desktop'),
  'o bundle só pode ser criado depois da suíte',
);
const fixStep = workflow.slice(workflow.indexOf('- name: Corrigir o AppImage para distribuições novas'), workflow.indexOf('- name: Anexar bundles'));
assert.match(fixStep, /\n\s+if: runner\.os == 'Linux' && !inputs\.tests_only\n/, 'a correção do AppImage roda só no Linux e quando houve bundle');
assert.ok(
  workflow.indexOf('- name: Criar bundle sem assinatura no Linux') < workflow.indexOf('- name: Corrigir o AppImage para distribuições novas')
    && workflow.indexOf('- name: Corrigir o AppImage para distribuições novas') < workflow.indexOf('- name: Anexar bundles'),
  'o AppImage anexado ao run é o corrigido',
);
assert.ok(!workflow.includes('secrets.'), 'a CI de push e PR não pode consumir segredos');
const integration = readFileSync(`${root}/.github/workflows/headscale-integration.yml`, 'utf8');
// O modo Headscale saiu do RPC do sidecar v2: a integração antiga fica só manual até CON-070.
assert.match(integration, /^on:\n {2}workflow_dispatch:\n/m, 'a integração do Headscale só roda por disparo manual');
assert.doesNotMatch(integration, /^ {2}(push|pull_request|schedule):/m, 'a integração do Headscale não roda mais em push, PR ou agenda');
assert.ok(
  workflow.indexOf('npm test') < workflow.indexOf('npm run test:browser'),
  'os checks de navegador rodam depois da suíte',
);
const browserPackage = JSON.parse(readFileSync(`${root}/tools/browser/package.json`, 'utf8'));
assert.match(browserPackage.dependencies.playwright, /^\d+\.\d+\.\d+$/, 'o Playwright precisa de versão exata');
const { SCENARIOS, verdict, viteFsPath } = await import(new URL('../browser/run-browser-checks.mjs', import.meta.url));
assert.deepEqual(SCENARIOS.map(({ name }) => name), ['desktop window toolbar linux', 'desktop window toolbar windows', 'desktop window toolbar macos', 'desktop studio', 'desktop network', 'phone terminal', 'desktop restored history tail windows', 'desktop restored history tail macos', 'desktop dialog geometry', 'desktop dialog geometry on a narrow window', 'desktop idle tabs']);
// A geometria dos diálogos precisa ser medida no build de produção: é lá que o
// emotion injeta por CSSOM e que o Vite decide a ordem dos pedaços.
assert.ok(SCENARIOS.some(({ origin }) => origin === 'build'), 'nenhum cenário roda contra o build de produção');
assert.equal(verdict('PASS: ok'), 'pass');
assert.equal(verdict('FAIL: erro'), 'fail');
assert.equal(verdict('CHECK: Cialai'), 'pending');
assert.equal(viteFsPath('/repo/', 'packages/ui/scripts/check-studio-browser.js'), '/@fs/repo/packages/ui/scripts/check-studio-browser.js');
assert.equal(viteFsPath('D:\\a\\cialai\\', 'packages/ui/x.js'), '/@fs/D:/a/cialai/packages/ui/x.js');

const ciConfig = JSON.parse(readFileSync(`${root}/apps/desktop/src-tauri/tauri.ci.conf.json`, 'utf8'));
assert.equal(ciConfig.bundle.createUpdaterArtifacts, false, 'o bundle da CI não pode exigir a chave privada do updater');

// Bindings móveis: disparo manual, mesmo script e NDK do Codemagic e anexo à release só com tag.
const { createRequire } = await import('node:module');
// O mesmo js-yaml que o teste do codemagic.yaml resolve a partir do app móvel.
const yaml = createRequire(`${root}/apps/mobile/package.json`)('js-yaml');
const desktopFlow = yaml.load(workflow);
assert.equal(desktopFlow.on.workflow_dispatch.inputs.tests_only.type, 'boolean');
assert.equal(desktopFlow.on.workflow_dispatch.inputs.tests_only.default, false, 'a CI completa continua sendo o padrão');
const desktopSteps = desktopFlow.jobs.desktop.steps;
assert.equal(desktopSteps.find((step) => step.name === 'Executar suítes').if, undefined, 'tests_only não pode pular as suítes');
for (const [name, condition] of [
  ['Criar bundle sem assinatura', "runner.os != 'Linux' && !inputs.tests_only"],
  ['Preparar os plugins do GStreamer do AppImage', "runner.os == 'Linux' && !inputs.tests_only"],
  ['Criar bundle sem assinatura no Linux', "runner.os == 'Linux' && !inputs.tests_only"],
  ['Corrigir o AppImage para distribuições novas', "runner.os == 'Linux' && !inputs.tests_only"],
  ['Anexar bundles', '!inputs.tests_only'],
]) assert.equal(desktopSteps.find((step) => step.name === name)?.if, condition, `${name} respeita tests_only`);
const mobileSource = readFileSync(`${root}/.github/workflows/mobile-artifacts.yml`, 'utf8');
const mobile = yaml.load(mobileSource);
assert.deepEqual(Object.keys(mobile.on), ['workflow_dispatch'], 'os bindings móveis só rodam por disparo manual');
assert.equal(mobile.permissions.contents, 'read');
const bindings = mobile.jobs.bindings;
assert.equal(bindings['runs-on'], 'macos-15');
const codemagic = yaml.load(readFileSync(`${root}/codemagic.yaml`, 'utf8'));
assert.equal(mobile.env.ANDROID_NDK_VERSION, codemagic.workflows['android-play'].environment.ndk, 'o NDK dos bindings acompanha o Codemagic');
const mobileRuns = bindings.steps.map((step) => step.run || '').join('\n');
assert.match(mobileRuns, /tools\/build-tunnel-mobile\.sh all "\$RUNNER_TEMP\/mobile"/);
assert.match(mobileRuns, /shasum -a 256 -c Tunnelcore\.xcframework\.zip\.sha256/);
assert.match(mobileRuns, /shasum -a 256 -c tunnelcore\.aar\.sha256/);
const attach = bindings.steps.find((step) => /gh release upload/.test(step.run || ''));
assert.equal(attach?.if, "inputs.tag != ''", 'sem tag os bindings não tocam em nenhuma release');
assert.match(attach.run, /release-assets\.mjs checksums "\$RELEASE_TAG"/, 'o SHA256SUMS da release precisa cobrir os bindings');
assert.deepEqual([...mobileSource.matchAll(/secrets\.([A-Z_]+)/g)].map((match) => match[1]), ['GITHUB_TOKEN']);
// App iOS para o simulador: opcional, depois dos bindings, sem assinatura e sem secrets.
const iosApp = mobile.jobs['ios-app'];
assert.equal(iosApp.if, 'inputs.ios_app', 'o app iOS só compila quando pedido');
assert.equal(iosApp.needs, 'bindings', 'o app iOS usa o XCFramework recém compilado');
const iosRuns = iosApp.steps.map((step) => step.run || '').join('\n');
assert.match(iosRuns, /CODE_SIGNING_ALLOWED=NO/, 'o app do simulador não assina');
assert.match(iosRuns, /-sdk iphonesimulator/);
const binder = readFileSync(`${root}/tools/build-tunnel-mobile.sh`, 'utf8');
assert.match(binder, /cd "\$output_dir" && shasum -a 256 Tunnelcore\.xcframework\.zip > Tunnelcore\.xcframework\.zip\.sha256/, 'o hash publicado não leva caminho do runner');
assert.match(binder, /cd "\$output_dir" && shasum -a 256 tunnelcore\.aar > tunnelcore\.aar\.sha256/);

// Laboratório de NAT e reserva: só disparo manual; a agenda fica para CON-072.
const netLabSource = readFileSync(`${root}/.github/workflows/net-lab.yml`, 'utf8');
const netLab = yaml.load(netLabSource);
assert.equal(netLab.permissions.contents, 'read');
assert.ok(!netLabSource.includes('secrets.'), 'o laboratório não pode consumir segredos');
const labJob = netLab.jobs['nat-and-fallback'];
assert.equal(labJob['runs-on'], 'ubuntu-latest');
assert.ok(labJob.steps.some((step) => step.uses === 'actions/setup-go@v5' && step.with?.['go-version-file'] === 'packages/tunnel-core/go.mod'));
const labRun = labJob.steps.find((step) => step.run === 'npm run test:netlab');
assert.ok(labRun, 'o workflow roda npm run test:netlab');
assert.equal(labRun.env?.NETLAB_ARTIFACTS, '${{ runner.temp }}/net-lab', 'o relatório do laboratório vai para o artefato');
assert.ok(labJob.steps.some((step) => step.uses === 'actions/upload-artifact@v4' && step.if === 'always()'), 'relatório e logs sobem mesmo com falha');
const rootPackage = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
assert.equal(rootPackage.scripts['test:netlab'], 'node tools/run.mjs netlab');
const runJobs = readFileSync(`${root}/tools/run.mjs`, 'utf8');
assert.match(runJobs, /netlab: \{\n\s+cwd: 'packages\/tunnel-core',/);
assert.match(runJobs, /'go', 'test', '-mod=readonly', '-tags=netlab', '-count=1', '-timeout=25m', '-v', '-run', 'TestNetLab', '\.\/integration'/);
const labCompose = yaml.load(readFileSync(`${root}/tools/net-lab/compose.yaml`, 'utf8'));
assert.deepEqual(Object.keys(labCompose.services).sort(), ['desktop', 'phone', 'phone-lan', 'relay', 'router-desktop', 'router-phone', 'stun']);
assert.match(labCompose.services.stun.image, /^coturn\/coturn:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/, 'o coturn do laboratório tem versão e digest fixos');
assert.match(readFileSync(`${root}/tools/net-lab/Dockerfile`, 'utf8'), /^FROM alpine:\d+\.\d+@sha256:[0-9a-f]{64}$/m, 'a imagem base do laboratório tem digest fixo');
for (const [name, network] of Object.entries(labCompose.networks)) {
  assert.match(network.ipam?.config?.[0]?.subnet ?? '', /^\d+\.\d+\.\d+\.\d+\/24$/, `rede do laboratório sem sub-rede fixa: ${name}`);
}
const labRouter = readFileSync(`${root}/tools/net-lab/node/netlab-router`, 'utf8');
assert.match(labRouter, /--random-fully/, 'o NAT simétrico sorteia a porta pública por destino');
assert.match(labRouter, /-j DNAT --to-destination "\$LAN_HOST"/, 'o NAT cone encaminha o UDP de entrada ao host interno');
assert.match(readFileSync(`${root}/packages/tunnel-core/integration/netlab_test.go`, 'utf8'), /^\/\/go:build netlab$/m, 'o laboratório fica fora do go test comum');

// Smoke do AppImage corrigido em Linux real: só disparo manual, e o deploy-full o dispara antes da tag.
const smokeSource = readFileSync(`${root}/.github/workflows/appimage-smoke.yml`, 'utf8');
const smoke = yaml.load(smokeSource);
assert.equal(smoke.permissions.contents, 'read');
assert.ok(!smokeSource.includes('secrets.'), 'o smoke do AppImage não pode consumir segredos');
const bundleJob = smoke.jobs.bundle;
assert.equal(bundleJob['runs-on'], 'ubuntu-22.04', 'o AppImage sai do mesmo Ubuntu da release');
const bundleRuns = bundleJob.steps.map((step) => step.run || '').join('\n');
const bundleOrder = [
  [stageGstreamer, 'o smoke prepara os plugins do GStreamer antes do bundle'],
  ['npm run build --workspace @cialai/desktop -- --config src-tauri/tauri.ci.conf.json --bundles appimage', 'o smoke cria o AppImage sem a chave do updater'],
  ['node tools/release/fix-appimage.mjs apps/desktop/src-tauri/target/release/bundle/appimage/*.AppImage', 'o smoke abre o AppImage corrigido'],
  ['npx tauri signer sign "${appimage[0]}"', 'a assinatura descartável cobre o arquivo corrigido'],
  ['verify-updater-signature.mjs" "${appimage[0]}" --public-key', 'a assinatura descartável é conferida'],
];
bundleOrder.forEach(([text, message], index) => {
  assert.ok(bundleRuns.includes(text) && (index === 0 || bundleRuns.indexOf(bundleOrder[index - 1][0]) < bundleRuns.indexOf(text)), message);
});
assert.ok(bundleJob.steps.some((step) => step.uses === 'actions/upload-artifact@v4' && step.with?.name === 'cialai-appimage'), 'o AppImage corrigido segue para os smokes');
assert.equal(smoke.jobs.ubuntu['runs-on'], 'ubuntu-24.04');
assert.equal(smoke.jobs.arch.container, 'archlinux:latest');
for (const [name, packages] of [['ubuntu', ['xvfb', 'libgl1-mesa-dri', 'libwebkit2gtk-4.1-0', 'gvfs']], ['arch', ['mesa', 'webkit2gtk-4.1', 'gvfs', 'xorg-server-xvfb']]]) {
  const job = smoke.jobs[name];
  assert.equal(job.needs, 'bundle');
  const runs = job.steps.map((step) => step.run || '').join('\n');
  for (const item of packages) assert.match(runs, new RegExp(`\\s${item.replaceAll('.', '\\.')}(\\s|$)`), `${name} instala ${item}`);
  assert.match(runs, /tools\/release\/appimage\/smoke\.sh appimage\/\*\.AppImage 20 smoke-logs/, `${name} abre o AppImage por 20 s`);
  assert.ok(job.steps.some((step) => step.uses === 'actions/upload-artifact@v4' && step.if === 'always()'), `${name} guarda logs e capturas mesmo com falha`);
}
assert.match(smoke.jobs.arch.steps.map((step) => step.run || '').join('\n'), /tools\/release\/appimage\/mesa-conflicts\.sh appimage\/\*\.AppImage/, 'o Arch confere as dependências do Mesa');
const smokeScript = readFileSync(`${root}/tools/release/appimage/smoke.sh`, 'utf8');
for (const guard of ['Aborting', 'undefined symbol', 'Failed to load module: ', 'core dumped', 'WebKitWebProcess', 'WebKitNetworkProcess', 'launch extraido /', 'LD_LIBRARY_PATH PYTHONHOME PYTHONPATH PERLLIB QT_PLUGIN_PATH', 'GST_PLUGIN_SYSTEM_PATH_1_0=', 'GStreamer element']) {
  assert.ok(smokeScript.includes(guard), `o smoke do AppImage perdeu a guarda: ${guard}`);
}

// Só o dono do projeto dispara os workflows, decidido em 30/09/2026: push, PR e
// agenda não rodam sozinhos, e a tag v* segue disparando a release. Os jobs sem
// `needs` conferem quem disparou; os demais pulam junto com eles.
const OWNER_GUARD = `contains(fromJSON('["ordinum-br","focoamorim"]'), github.triggering_actor)`;
const workflowsDir = `${root}/.github/workflows`;
for (const file of readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name))) {
  const flow = yaml.load(readFileSync(`${workflowsDir}/${file}`, 'utf8'));
  const broto = file === 'release-broto.yml';
  const release = file === 'release.yml' || broto;
  assert.deepEqual(Object.keys(flow.on).sort(), release ? ['push', 'workflow_dispatch'] : ['workflow_dispatch'], `${file} só roda por disparo manual`);
  if (release) assert.deepEqual(flow.on.push, { tags: [broto ? 'broto-v*' : 'v*'] }, 'a release só dispara sozinha pela tag própria');
  for (const [name, job] of Object.entries(flow.jobs)) {
    if (broto && name === 'publish') {
      // Publication-only dispatch reuses two previously verified builds.
      assert.equal(job.needs, 'build');
      assert.equal(job.if, `always() && ${OWNER_GUARD} && (needs.build.result == 'success' || (github.event_name == 'workflow_dispatch' && inputs.publish_run != '' && startsWith(inputs.tag, 'broto-v')))`);
      const validation = job.steps.find((step) => step.name === 'Validate the existing build run before reusing its artifacts');
      assert.equal(validation?.if, "inputs.publish_run != ''");
      for (const guard of ['.headSha == $expected', '.workflowName == "Release Broto"', '($builds | length) == 2', 'all($builds[]; .conclusion == "success")']) {
        assert.ok(validation.run.includes(guard), `a publicação reutilizada precisa conferir ${guard}`);
      }
    } else if (job.needs) {
      assert.doesNotMatch(job.if ?? '', /always\(\)|cancelled\(\)|failure\(\)/, `${file} ${name} não pode rodar com o job anterior pulado`);
    } else {
      assert.equal(job.if, broto ? `inputs.publish_run == '' && startsWith(github.ref, 'refs/tags/broto-v') && ${OWNER_GUARD}` : OWNER_GUARD, `${file} ${name} precisa conferir quem disparou`);
    }
  }
}

console.log('PASS ci matrix: Linux, Windows, macOS, bundle unsigned, fixed AppImage, AppImage smoke, artifacts, mobile bindings, net lab and owner-only workflows');
