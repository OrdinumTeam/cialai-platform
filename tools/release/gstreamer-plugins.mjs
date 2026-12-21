// SPDX-License-Identifier: Apache-2.0
// Plugins do GStreamer que o AppImage leva.
//
// O WebKitGTK do bundle toca áudio pelo GStreamer 1.20 do Ubuntu 22.04, que procura plugins em
// /usr/lib/x86_64-linux-gnu/gstreamer-1.0. No Arch essa pasta não existe e no Ubuntu 24.04 ou mais novo ela
// só tem plugins de um GStreamer mais novo, que o 1.20 recusa. Sem o autoaudiosink, o WebKitWebProcess aborta
// no primeiro som, como o alerta de um terminal fora de vista ou um áudio aberto no editor. O AppImage leva
// então os plugins desta lista, do mesmo Ubuntu 22.04 do build, e o AppRun aponta o GStreamer só para eles.
//
// Quem copia é o linuxdeploy-plugin-gstreamer, ligado por bundle.linux.appimage.bundleMediaFramework. Sem
// GSTREAMER_PLUGINS_DIR ele copia tudo o que o sistema do build tiver, inclusive plugins que dependem de
// bibliotecas que o linuxdeploy deixa fora do bundle, como o libgstjack. Por isso o build prepara antes uma
// pasta só com esta lista e grava as duas variáveis no ambiente dos passos seguintes:
//
//   node tools/release/gstreamer-plugins.mjs --stage "$RUNNER_TEMP/gstreamer" >> "$GITHUB_ENV"
//
// O fix-appimage confere a mesma lista no bundle e tira o que sobrar.
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Onde o linuxdeploy-plugin-gstreamer grava os plugins e o scanner dentro do AppDir.
export const GSTREAMER_PLUGIN_DIR = 'usr/lib/gstreamer-1.0';
export const GSTREAMER_HELPER_DIR = 'usr/lib/gstreamer1.0/gstreamer-1.0';

// Elementos que a libwebkit2gtk do bundle cria para tocar áudio no <audio>, no editor e no Web Audio, com o
// pacote do Ubuntu 22.04 que traz cada plugin. Vídeo e outros codecs ficam de fora: sem plugin, o WebKit
// recusa o arquivo e o editor oferece o app padrão, sem abortar.
export const GSTREAMER_PLUGINS = Object.freeze([
  { file: 'libgstcoreelements.so', apt: 'libgstreamer1.0-0', reason: 'queue, typefind, capsfilter, valve e fakesink' },
  { file: 'libgstplayback.so', apt: 'gstreamer1.0-plugins-base', reason: 'playbin, decodebin e parsebin do elemento de mídia' },
  { file: 'libgsttypefindfunctions.so', apt: 'gstreamer1.0-plugins-base', reason: 'reconhecimento do formato do arquivo' },
  { file: 'libgstapp.so', apt: 'gstreamer1.0-plugins-base', reason: 'appsrc e appsink do WebKit' },
  { file: 'libgstaudioconvert.so', apt: 'gstreamer1.0-plugins-base', reason: 'conversão do formato das amostras' },
  { file: 'libgstaudioresample.so', apt: 'gstreamer1.0-plugins-base', reason: 'conversão da taxa de amostragem' },
  { file: 'libgstvolume.so', apt: 'gstreamer1.0-plugins-base', reason: 'volume do elemento de mídia' },
  { file: 'libgstgio.so', apt: 'gstreamer1.0-plugins-base', reason: 'giostreamsrc do decodeAudioData' },
  { file: 'libgstwavparse.so', apt: 'gstreamer1.0-plugins-good', reason: 'o WAV dos alertas' },
  { file: 'libgstaudiofx.so', apt: 'gstreamer1.0-plugins-good', reason: 'scaletempo, que mantém o tom fora da velocidade normal' },
  { file: 'libgstinterleave.so', apt: 'gstreamer1.0-plugins-good', reason: 'deinterleave do Web Audio' },
  { file: 'libgstautodetect.so', apt: 'gstreamer1.0-plugins-good', reason: 'autoaudiosink, sem o qual o WebKitWebProcess aborta' },
  { file: 'libgstpulseaudio.so', apt: 'gstreamer1.0-pulseaudio', reason: 'saída pelo PulseAudio e pelo pipewire-pulse' },
  { file: 'libgstalsa.so', apt: 'gstreamer1.0-alsa', reason: 'saída pela ALSA quando não há servidor de som' },
]);

// O GStreamer carrega cada plugin num processo à parte ao montar o registro; sem o scanner do bundle ele
// carregaria os plugins no próprio WebKitWebProcess.
export const GSTREAMER_HELPERS = Object.freeze([
  { file: 'gst-plugin-scanner', apt: 'libgstreamer1.0-0', reason: 'scanner do registro de plugins' },
]);

// As mesmas pastas que o linuxdeploy-plugin-gstreamer usaria sem as variáveis.
export function systemGstreamerDirs(arch = process.arch) {
  const triplet = { x64: 'x86_64', arm64: 'aarch64' }[arch] ?? arch;
  const multiarch = `/usr/lib/${triplet}-linux-gnu/gstreamer-1.0`;
  return {
    plugins: existsSync(multiarch) ? multiarch : '/usr/lib/gstreamer-1.0',
    helpers: `/usr/lib/${triplet}-linux-gnu/gstreamer1.0/gstreamer-1.0`,
  };
}

function copyAll(entries, from, to) {
  const missing = entries.filter(({ file }) => !existsSync(join(from, file)));
  if (missing.length) return missing.map(({ file, apt }) => `${join(from, file)} (apt install ${apt})`);
  mkdirSync(to, { recursive: true });
  for (const { file } of entries) {
    copyFileSync(join(from, file), join(to, file));
    chmodSync(join(to, file), statSync(join(from, file)).mode);
  }
  return [];
}

// Monta <pasta>/plugins e <pasta>/helpers só com as listas acima e devolve as variáveis do plugin.
export function stageGstreamer(target, from = systemGstreamerDirs()) {
  const root = resolve(target);
  const plugins = join(root, 'plugins');
  const helpers = join(root, 'helpers');
  rmSync(root, { recursive: true, force: true });
  const missing = [...copyAll(GSTREAMER_PLUGINS, from.plugins, plugins), ...copyAll(GSTREAMER_HELPERS, from.helpers, helpers)];
  if (missing.length) {
    rmSync(root, { recursive: true, force: true });
    throw new Error(`GStreamer files missing on the build machine:\n  ${missing.join('\n  ')}`);
  }
  return { GSTREAMER_PLUGINS_DIR: plugins, GSTREAMER_HELPERS_DIR: helpers };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--stage') {
    console.error('Usage: gstreamer-plugins.mjs --stage <dir>');
    process.exit(64);
  }
  const env = stageGstreamer(args[1]);
  console.error(`staged ${GSTREAMER_PLUGINS.length} GStreamer plugins and ${GSTREAMER_HELPERS.length} helper in ${resolve(args[1])}`);
  for (const [name, value] of Object.entries(env)) console.log(`${name}=${value}`);
}
