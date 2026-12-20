import * as LocalAuthentication from 'expo-local-authentication';

import { authenticateWithDevice, BiometricSession, normalizeBiometricPolicy, SESSION_BACKGROUND_TTL_MS, type AuthOutcome } from './biometrics';

jest.mock('expo-local-authentication', () => ({ authenticateAsync: jest.fn() }));

const granted = async (): Promise<AuthOutcome> => 'granted';

describe('biometric session', () => {
  test('starts locked and caches only a successful session authorization', async () => {
    const authenticate = jest.fn(granted);
    const session = new BiometricSession(authenticate);
    expect(session.isUnlocked()).toBe(false);
    await expect(session.authorize('session', 'Abrir terminal')).resolves.toBe(true);
    await expect(session.authorize('session', 'Editar arquivo')).resolves.toBe(true);
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(session.isUnlocked()).toBe(true);
  });

  test('requests authorization for every action', async () => {
    const authenticate = jest.fn(granted);
    const session = new BiometricSession(authenticate);
    await session.authorize('action', 'Primeira tecla');
    await session.authorize('action', 'Encerrar terminal');
    expect(authenticate).toHaveBeenCalledTimes(2);
  });

  test('does not unlock after a canceled prompt', async () => {
    const session = new BiometricSession(async () => 'denied');
    await expect(session.authorize('session', 'Abrir terminal')).resolves.toBe(false);
    expect(session.isUnlocked()).toBe(false);
  });

  test('locks after five minutes in the background and signals the transition once', async () => {
    let now = 1_000;
    const session = new BiometricSession(granted, () => now);
    await session.authorize('session', 'Abrir terminal');
    expect(session.handleAppState('background')).toBe(false);
    now += SESSION_BACKGROUND_TTL_MS;
    expect(session.handleAppState('active')).toBe(true);
    expect(session.isUnlocked()).toBe(false);
    expect(session.handleAppState('active')).toBe(false);
  });

  test('keeps the session unlocked after a short background interval', async () => {
    let now = 1_000;
    const session = new BiometricSession(granted, () => now);
    await session.authorize('session', 'Abrir terminal');
    session.handleAppState('inactive');
    now += SESSION_BACKGROUND_TTL_MS - 1;
    expect(session.handleAppState('active')).toBe(false);
    expect(session.isUnlocked()).toBe(true);
  });

  test('signals expiry even when only an action grant existed in the page', async () => {
    let now = 1_000;
    const session = new BiometricSession(granted, () => now);
    await session.authorize('action', 'Primeira tecla');
    session.handleAppState('background');
    now += SESSION_BACKGROUND_TTL_MS;
    expect(session.handleAppState('active')).toBe(true);
  });

  test('policy off never prompts and counts as unlocked', async () => {
    const authenticate = jest.fn(granted);
    const session = new BiometricSession(authenticate);
    session.setPolicy('off');
    await expect(session.authorize('action', 'Primeira tecla')).resolves.toBe(true);
    await expect(session.authorize('session', 'Abrir terminal')).resolves.toBe(true);
    expect(authenticate).not.toHaveBeenCalled();
    expect(session.isUnlocked()).toBe(true);
  });

  test('policy session prompts once for actions until the session locks', async () => {
    const authenticate = jest.fn(granted);
    const session = new BiometricSession(authenticate);
    session.setPolicy('session');
    await session.authorize('action', 'Primeira tecla');
    await session.authorize('action', 'Encerrar terminal');
    expect(authenticate).toHaveBeenCalledTimes(1);
    session.lock();
    await session.authorize('action', 'Primeira tecla');
    expect(authenticate).toHaveBeenCalledTimes(2);
    session.setPolicy('always');
    await session.authorize('action', 'Primeira tecla');
    expect(authenticate).toHaveBeenCalledTimes(3);
  });

  test('normalizeBiometricPolicy falls back to always', () => {
    expect(normalizeBiometricPolicy('off')).toBe('off');
    expect(normalizeBiometricPolicy('session')).toBe('session');
    expect(normalizeBiometricPolicy('anything')).toBe('always');
    expect(new BiometricSession(granted).getPolicy()).toBe('always');
  });

  test('ignores a successful prompt completed after the session was invalidated', async () => {
    let finishPrompt: ((value: AuthOutcome) => void) | undefined;
    const session = new BiometricSession(() => new Promise(resolve => { finishPrompt = resolve; }));
    const authorization = session.authorize('session', 'Abrir terminal');
    await Promise.resolve();
    session.lock();
    finishPrompt?.('granted');
    await expect(authorization).resolves.toBe(false);
    expect(session.isUnlocked()).toBe(false);
  });

  test('a device without a lock answers no-lock and never opens the session', async () => {
    const authenticate = jest.fn(async (): Promise<AuthOutcome> => 'no-lock');
    const session = new BiometricSession(authenticate);
    await expect(session.check('session', 'Link')).resolves.toBe('no-lock');
    // Para a página nada muda: sem bloqueio de tela a ação continua barrada.
    await expect(session.authorize('session', 'Abrir terminal')).resolves.toBe(false);
    expect(session.isUnlocked()).toBe(false);
    expect(authenticate).toHaveBeenCalledTimes(2);
  });

  test('check reports granted from an open session and off policy without asking', async () => {
    const authenticate = jest.fn(granted);
    const session = new BiometricSession(authenticate);
    await expect(session.check('session', 'Link')).resolves.toBe('granted');
    await expect(session.check('session', 'Link')).resolves.toBe('granted');
    expect(authenticate).toHaveBeenCalledTimes(1);
    const off = new BiometricSession(async () => 'denied');
    off.setPolicy('off');
    await expect(off.check('session', 'Link')).resolves.toBe('granted');
  });

  test('an answer that arrives after the lock counts as denied', async () => {
    let finishPrompt: ((value: AuthOutcome) => void) | undefined;
    const session = new BiometricSession(() => new Promise(resolve => { finishPrompt = resolve; }));
    const outcome = session.check('session', 'Link');
    await Promise.resolve();
    session.lock();
    finishPrompt?.('no-lock');
    await expect(outcome).resolves.toBe('denied');
  });
});

describe('device authentication', () => {
  const authenticateAsync = LocalAuthentication.authenticateAsync as jest.Mock;

  test.each([
    [{ success: true }, 'granted'],
    [{ success: false, error: 'not_enrolled' }, 'no-lock'],
    [{ success: false, error: 'passcode_not_set' }, 'no-lock'],
    [{ success: false, error: 'not_available' }, 'no-lock'],
    [{ success: false, error: 'user_cancel' }, 'denied'],
    [{ success: false, error: 'system_cancel' }, 'denied'],
    [{ success: false, error: 'authentication_failed' }, 'denied'],
    [{ success: false, error: 'lockout' }, 'denied'],
    [{ success: false, error: 'missing_usage_description' }, 'denied'],
    [{ success: false, error: 'unknown' }, 'denied']
  ])('maps %j to %s', async (result, outcome) => {
    authenticateAsync.mockResolvedValueOnce(result);
    await expect(authenticateWithDevice('Link')).resolves.toBe(outcome);
  });

  test('a thrown prompt counts as denied', async () => {
    authenticateAsync.mockRejectedValueOnce(new Error('no activity'));
    await expect(authenticateWithDevice('Link')).resolves.toBe('denied');
  });
});
