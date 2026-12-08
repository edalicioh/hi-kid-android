import { Preferences } from '@capacitor/preferences';
import type { ServerConfig } from '../types/api';

const STORAGE_KEY = 'hikid.v1.server_config';

export const MIN_TOKEN_LENGTH = 16;

/**
 * RNF-09 (pendência aberta para produção):
 * Na V1 de testes técnicos (D-13), a URL e o token são persistidos por meio do
 * armazenamento local padrão (Capacitor Preferences / localStorage) sem criptografia
 * em Android Keystore. Antes de qualquer uso real por crianças ou distribuição,
 * o armazenamento de credenciais deverá migrar para keystore nativo seguro.
 */
export interface SettingsStorageDriver {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const capacitorPreferencesDriver: SettingsStorageDriver = {
  async getItem(key: string): Promise<string | null> {
    try {
      const result = await Preferences.get({ key });
      return result.value ?? null;
    } catch {
      if (typeof globalThis.localStorage !== 'undefined') {
        return globalThis.localStorage.getItem(key);
      }
      return null;
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    try {
      await Preferences.set({ key, value });
    } catch {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(key, value);
      }
    }
  },
  async removeItem(key: string): Promise<void> {
    try {
      await Preferences.remove({ key });
    } catch {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.removeItem(key);
      }
    }
  },
};

export type SettingsValidationResult =
  | { ok: true; value: ServerConfig }
  | { ok: false; error: string };

export function validateAndNormalizeSettings(
  rawBaseUrl: string,
  rawToken: string,
): SettingsValidationResult {
  const trimmedUrl = rawBaseUrl.trim();
  const trimmedToken = rawToken.trim();

  if (!trimmedUrl) {
    return {
      ok: false,
      error: 'Informe o endereço do servidor local (ex.: http://192.168.x.x:8080).',
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmedUrl);
  } catch {
    return {
      ok: false,
      error: 'Endereço do servidor inválido. Use http:// ou https:// com host válido.',
    };
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return {
      ok: false,
      error: 'O endereço deve começar com http:// ou https://.',
    };
  }

  if (!parsedUrl.hostname) {
    return {
      ok: false,
      error: 'Informe um host ou IP válido no endereço do servidor.',
    };
  }

  if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    return {
      ok: false,
      error: 'Use apenas o endereço base do servidor, sem usuário, parâmetros ou fragmentos.',
    };
  }

  if (!trimmedToken) {
    return {
      ok: false,
      error: 'Informe o token Bearer do servidor.',
    };
  }

  if (trimmedToken.length < MIN_TOKEN_LENGTH) {
    return {
      ok: false,
      error: `O token Bearer deve ter pelo menos ${MIN_TOKEN_LENGTH} caracteres.`,
    };
  }

  if (/\s/.test(trimmedToken)) {
    return {
      ok: false,
      error: 'O token Bearer não pode conter espaços ou quebras de linha.',
    };
  }

  const cleanPath = parsedUrl.pathname === '/' ? '' : parsedUrl.pathname.replace(/\/+$/, '');
  const normalizedBaseUrl = `${parsedUrl.origin}${cleanPath}`;

  return {
    ok: true,
    value: {
      baseUrl: normalizedBaseUrl,
      token: trimmedToken,
    },
  };
}

export async function loadSettings(
  driver: SettingsStorageDriver = capacitorPreferencesDriver,
): Promise<ServerConfig | null> {
  const raw = await driver.getItem(STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ServerConfig>;
    if (typeof parsed.baseUrl !== 'string' || typeof parsed.token !== 'string') {
      return null;
    }
    const validation = validateAndNormalizeSettings(parsed.baseUrl, parsed.token);
    return validation.ok ? validation.value : null;
  } catch {
    return null;
  }
}

export async function saveSettings(
  config: ServerConfig,
  driver: SettingsStorageDriver = capacitorPreferencesDriver,
): Promise<ServerConfig> {
  const validation = validateAndNormalizeSettings(config.baseUrl, config.token);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  await driver.setItem(STORAGE_KEY, JSON.stringify(validation.value));
  return validation.value;
}

export async function clearSettings(
  driver: SettingsStorageDriver = capacitorPreferencesDriver,
): Promise<void> {
  await driver.removeItem(STORAGE_KEY);
}
