import * as LocalAuthentication from 'expo-local-authentication';
import type { AppStateStatus } from 'react-native';

import { t } from '../i18n';

export type AuthLevel = 'session' | 'action';
// Resposta da verificação do aparelho. `no-lock`: o aparelho não tem como
// verificar ninguém, porque não há bloqueio de tela nem biometria disponível.
export type AuthOutcome = 'granted' | 'denied' | 'no-lock';
export type Authenticate = (reason: string) => Promise<AuthOutcome>;

// Quando a biometria é pedida, escolha dos ajustes: sempre, como o desenho
// original, só ao abrir o computador, ou nunca.
export type BiometricPolicy = 'always' | 'session' | 'off';
export const BIOMETRIC_POLICIES: readonly BiometricPolicy[] = ['always', 'session', 'off'];
export const BIOMETRIC_STORAGE_KEY = 'cialai.biometrics';

export function normalizeBiometricPolicy(value: unknown): BiometricPolicy {
  return value === 'session' || value === 'off' ? value : 'always';
}

export const SESSION_BACKGROUND_TTL_MS = 5 * 60 * 1_000;

// Erros em que o sistema nem chega a perguntar. Cancelar, errar, bloqueio por
// tentativas e qualquer erro desconhecido contam como recusa.
const NO_LOCK_ERRORS: ReadonlySet<string> = new Set(['not_enrolled', 'passcode_not_set', 'not_available']);

export async function authenticateWithDevice(reason: string): Promise<AuthOutcome> {
  try {
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: reason,
      cancelLabel: t('mobile.biometric.cancel'),
      fallbackLabel: t('mobile.biometric.fallback'),
      disableDeviceFallback: false
    });
    if (result.success) return 'granted';
    return NO_LOCK_ERRORS.has(result.error) ? 'no-lock' : 'denied';
  } catch {
    return 'denied';
  }
}

export class BiometricSession {
  private unlocked = false;
  private backgroundedAt: number | null = null;
  private epoch = 0;
  private policy: BiometricPolicy = 'always';
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly authenticate: Authenticate,
    private readonly now: () => number = Date.now
  ) {}

  isUnlocked(): boolean {
    return this.unlocked;
  }

  getPolicy(): BiometricPolicy {
    return this.policy;
  }

  setPolicy(policy: BiometricPolicy): void {
    this.policy = normalizeBiometricPolicy(policy);
  }

  lock(): boolean {
    const wasUnlocked = this.unlocked;
    this.epoch += 1;
    this.unlocked = false;
    return wasUnlocked;
  }

  handleAppState(nextState: AppStateStatus): boolean {
    if (nextState !== 'active') {
      if (this.backgroundedAt === null) this.backgroundedAt = this.now();
      return false;
    }
    if (this.backgroundedAt === null) return false;
    const elapsed = this.now() - this.backgroundedAt;
    this.backgroundedAt = null;
    if (elapsed < SESSION_BACKGROUND_TTL_MS) return false;
    this.lock();
    return true;
  }

  // Para a página, só `granted` libera: sem bloqueio de tela as ações
  // sensíveis continuam barradas, como sempre foram.
  async authorize(level: AuthLevel, reason: string): Promise<boolean> {
    return (await this.check(level, reason)) === 'granted';
  }

  // A mesma verificação, dizendo por que não liberou. `no-lock` nunca abre a
  // sessão: quem decide o que fazer sem bloqueio de tela é quem pergunta.
  check(level: AuthLevel, reason: string): Promise<AuthOutcome> {
    // Desligada: nada pergunta, e a sessão conta como aberta para a página.
    if (this.policy === 'off') {
      this.unlocked = true;
      return Promise.resolve('granted');
    }
    // Só ao abrir: cada ação vale como abertura, confirmada uma vez por
    // sessão e de novo depois do tempo em segundo plano.
    const effective: AuthLevel = this.policy === 'session' ? 'session' : level;
    const requestedAtEpoch = this.epoch;
    return new Promise(resolve => {
      this.queue = this.queue
        .then(async () => {
          if (requestedAtEpoch !== this.epoch) return resolve('denied');
          if (effective === 'session' && this.unlocked) return resolve('granted');
          const outcome = await this.authenticate(reason);
          // Bloqueado durante a pergunta: a resposta já não vale.
          if (requestedAtEpoch !== this.epoch) return resolve('denied');
          if (outcome === 'granted' && effective === 'session') this.unlocked = true;
          resolve(outcome);
        })
        .catch(() => resolve('denied'));
    });
  }
}
