import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ConfigContext } from 'expo/config';

import { SUPPORTED_LOCALES, dictionaries } from '@cialai/i18n';

import buildConfig, { PAIR_LINK_DOMAIN, PAIR_LINK_PATHS } from './app.config';
import { PAIR_LINK_HOST, PAIR_LINK_PATHS as READER_PATHS, readPairLink } from './src/links/pair-link';

const context = { config: {} } as ConfigContext;

describe('Expo app config', () => {
  const originalAppEnv = process.env.APP_ENV;
  const originalBuildNumber = process.env.PROJECT_BUILD_NUMBER;
  afterEach(() => {
    if (originalAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = originalAppEnv;
    if (originalBuildNumber === undefined) delete process.env.PROJECT_BUILD_NUMBER;
    else process.env.PROJECT_BUILD_NUMBER = originalBuildNumber;
  });

  test('defines both identities without a global cleartext bypass', () => {
    process.env.APP_ENV = 'production';
    const config = buildConfig(context);
    expect(config.name).toBe('Cialai');
    expect(config.platforms).toEqual(['ios', 'android']);
    expect(config.ios?.bundleIdentifier).toBe('br.com.ordinum.cialai');
    expect(config.android?.package).toBe('br.com.ordinum.cialai');
    expect(config.ios?.supportsTablet).toBe(false);
    expect(config.ios?.infoPlist).not.toHaveProperty('NSAppTransportSecurity');
  });

  test('declares the documentation exempt encryption, data protection, no backup and SDK plugin', () => {
    const config = buildConfig(context);
    expect(config.ios?.config?.usesNonExemptEncryption).toBe(false);
    expect(config.ios?.entitlements?.['com.apple.developer.default-data-protection'])
      .toBe('NSFileProtectionCompleteUntilFirstUserAuthentication');
    expect(config.android?.allowBackup).toBe(false);
    expect(config.plugins).toContainEqual(['./plugins/with-android-data-extraction.cjs']);
    expect(JSON.stringify(config.plugins)).toContain('targetSdkVersion');
  });

  test('embeds the Outfit family of the site, one existing file per weight on both systems', () => {
    const config = buildConfig(context);
    const plugin = config.plugins?.find(entry => Array.isArray(entry) && entry[0] === 'expo-font') as [string, {
      ios: { fonts: string[] }; android: { fonts: { fontFamily: string; fontDefinitions: { path: string; weight: number }[] }[] };
    }];
    expect(plugin).toBeDefined();
    const [, options] = plugin;
    expect(options.android.fonts[0]!.fontFamily).toBe('Outfit');
    expect(options.android.fonts[0]!.fontDefinitions.map(item => item.weight)).toEqual([400, 500, 600, 700, 800]);
    for (const path of options.ios.fonts) expect(readFileSync(join(__dirname, path)).subarray(0, 4)).toEqual(Buffer.from([0, 1, 0, 0]));
    expect(options.android.fonts[0]!.fontDefinitions.map(item => item.path)).toEqual(options.ios.fonts);
  });

  test('allows local notifications without the remote push entitlement', () => {
    const config = buildConfig(context);
    expect(config.android?.permissions).toContain('android.permission.POST_NOTIFICATIONS');
    expect(config.android?.blockedPermissions).toContain('android.permission.RECEIVE_BOOT_COMPLETED');
    expect(JSON.stringify(config.plugins)).not.toContain('expo-notifications');
    expect(config.ios?.entitlements).not.toHaveProperty('aps-environment');
  });

  test('opens the pairing link only for the exact domain and the two paths the reader accepts', () => {
    const config = buildConfig(context);
    expect(config.ios?.associatedDomains).toEqual(['applinks:cialai.com.br']);
    expect(config.android?.intentFilters).toEqual([{
      action: 'VIEW',
      autoVerify: true,
      category: ['BROWSABLE', 'DEFAULT'],
      data: [
        { scheme: 'https', host: 'cialai.com.br', path: '/p' },
        { scheme: 'https', host: 'cialai.com.br', path: '/b' }
      ]
    }]);
    // Sem prefixo nem padrão de caminho: só /p e /b exatos abrem o app.
    expect(JSON.stringify(config.android?.intentFilters)).not.toMatch(/pathPrefix|pathPattern|http"/);
    expect(PAIR_LINK_DOMAIN).toBe(PAIR_LINK_HOST);
    expect([...PAIR_LINK_PATHS]).toEqual([...READER_PATHS]);
    for (const path of PAIR_LINK_PATHS) {
      const payload = path === '/p' ? 'CIALAI2.AAAA' : 'CIALAIQ1.AAAA';
      expect(readPairLink(`https://${PAIR_LINK_DOMAIN}${path}#${payload}`)?.payload).toBe(payload);
    }
  });

  test('keeps the cialai scheme reserved without a pairing reader, as decision 012 asks', () => {
    const config = buildConfig(context);
    expect(config.scheme).toBe('cialai');
    expect(JSON.stringify(config.android?.intentFilters)).not.toContain('cialai"');
    expect(readPairLink('cialai://p#CIALAI2.AAAA')).toBeNull();
  });

  test('localizes native permission prompts from the shared dictionaries', () => {
    const config = buildConfig(context);
    expect(config.ios?.infoPlist?.CFBundleDevelopmentRegion).toBe('pt-BR');
    expect(config.ios?.infoPlist?.CFBundleLocalizations).toEqual([...SUPPORTED_LOCALES]);
    expect(Object.keys(config.locales ?? {})).toEqual([...SUPPORTED_LOCALES]);
    for (const locale of SUPPORTED_LOCALES) {
      expect(config.locales?.[locale]).toEqual({ ios: {
        NSCameraUsageDescription: dictionaries[locale]['mobile.permission.camera'],
        NSLocalNetworkUsageDescription: dictionaries[locale]['mobile.permission.localNetwork'],
        NSFaceIDUsageDescription: dictionaries[locale]['mobile.permission.faceId']
      } });
    }
    expect(config.ios?.infoPlist?.NSCameraUsageDescription).toBe(dictionaries['pt-BR']['mobile.permission.camera']);
    expect(JSON.stringify(config.locales)).toContain('cámara');
    expect(JSON.stringify(config.locales)).toContain('local network');
    expect(config.plugins).toContainEqual(['./plugins/with-android-locales.cjs', { locales: [...SUPPORTED_LOCALES] }]);
  });

  test('uses the approved Cialai icon on iOS and an adaptive icon on Android', () => {
    const config = buildConfig(context);
    expect(config.icon).toBe('../desktop/design/app-icon-1024.png');
    expect(config.android?.adaptiveIcon).toEqual({
      foregroundImage: '../desktop/design/android-foreground-1024.png',
      // A placa branca do ícone: o primeiro plano é a arte colorida, e o fundo
      // faz o papel da placa que o iPhone já traz desenhada.
      backgroundColor: '#FFFFFF'
    });
  });

  test('fails clearly for an invalid application environment', () => {
    process.env.APP_ENV = 'invalid';
    expect(() => buildConfig(context)).toThrow('APP_ENV');
  });

  test('builds Android only for the ABIs shipped by the gomobile binding', () => {
    const plugin = buildConfig(context).plugins?.find(
      entry => Array.isArray(entry) && entry[0] === 'expo-build-properties'
    ) as [string, { android: { buildArchs: string[] } }] | undefined;
    expect(plugin?.[1].android.buildArchs).toEqual(['arm64-v8a', 'x86_64']);
    const binder = readFileSync(join(__dirname, '../../tools/build-tunnel-mobile.sh'), 'utf8');
    expect(binder).toContain('-target=android/arm64,android/amd64');
  });

  test('declares the local discovery service and pins the in-process Tor pod once for iOS', () => {
    const config = buildConfig(context);
    expect(config.ios?.infoPlist?.NSBonjourServices).toEqual(['_cialai._udp']);
    expect(config.ios?.infoPlist?.NSLocalNetworkUsageDescription).toBe(dictionaries['pt-BR']['mobile.permission.localNetwork']);
    const plugin = config.plugins?.find(
      entry => Array.isArray(entry) && entry[0] === 'expo-build-properties'
    ) as [string, { ios: { extraPods: { name: string; version: string; modular_headers: boolean }[] } }] | undefined;
    const tor = plugin?.[1].ios.extraPods.find(pod => pod.name === 'Tor');
    expect(tor).toEqual({ name: 'Tor', version: expect.stringMatching(/^409\.\d+\.\d+$/), modular_headers: true });
    const podspec = readFileSync(join(__dirname, 'modules/cialai-tunnel/ios/CialaiTunnel.podspec'), 'utf8');
    expect(podspec).toContain(`spec.dependency 'Tor', '${tor?.version}'`);
  });

  test('uses the monotonic Codemagic build number as Android version code', () => {
    process.env.PROJECT_BUILD_NUMBER = '42';
    expect(buildConfig(context).android?.versionCode).toBe(42);
    process.env.PROJECT_BUILD_NUMBER = 'invalid';
    expect(() => buildConfig(context)).toThrow('project_build_number_invalid');
  });
});
