// SPDX-License-Identifier: Apache-2.0
// Monta a mesma janela de apps/broto para o APK, trocando o Tauri pela ponte
// da Activity. A saída vai para CIALAI_BROTO_ANDROID_WEB_OUT, que o script
// tools/broto/build-android.sh aponta para assets/web do build.
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const desktopWindow = resolve(here, '../../broto');
const fromDesktopWindow = createRequire(join(desktopWindow, 'package.json'));
const { default: react } = await import(pathToFileURL(fromDesktopWindow.resolve('@vitejs/plugin-react')).href);
const outDir = process.env.CIALAI_BROTO_ANDROID_WEB_OUT;
if (!outDir) throw new Error('Defina CIALAI_BROTO_ANDROID_WEB_OUT');

export default {
  root: desktopWindow,
  base: './',
  plugins: [react()],
  resolve: { alias: [{ find: /^@tauri-apps\/api\/core$/, replacement: join(here, 'bridge.js') }] },
  build: { target: ['es2020', 'chrome87'], outDir, emptyOutDir: true },
};
