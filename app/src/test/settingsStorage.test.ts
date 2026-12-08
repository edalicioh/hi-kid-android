import { describe, expect, it, vi } from 'vitest';
import {
  clearSettings,
  loadSettings,
  saveSettings,
  validateAndNormalizeSettings,
  type SettingsStorageDriver,
} from '../services/settingsStorage';

function createFakeDriver(): SettingsStorageDriver {
  const store = new Map<string, string>();
  return {
    getItem: vi.fn(async (key) => store.get(key) ?? null),
    setItem: vi.fn(async (key, val) => {
      store.set(key, val);
    }),
    removeItem: vi.fn(async (key) => {
      store.delete(key);
    }),
  };
}

describe('settingsStorage', () => {
  it('valida e normaliza URL HTTP/HTTPS removendo barra final', () => {
    const valid = validateAndNormalizeSettings(
      '  http://servidor.local:8080/  ',
      '  token-teste-valido-1234  ',
    );
    expect(valid).toEqual({
      ok: true,
      value: {
        baseUrl: 'http://servidor.local:8080',
        token: 'token-teste-valido-1234',
      },
    });
  });

  it('rejeita protocolo inválido, token curto e espaços no token', () => {
    expect(
      validateAndNormalizeSettings('ftp://servidor.local:8080', 'token-teste-valido-1234'),
    ).toMatchObject({ ok: false });

    expect(
      validateAndNormalizeSettings('http://servidor.local:8080', 'curto-123'),
    ).toMatchObject({ ok: false });

    expect(
      validateAndNormalizeSettings('http://servidor.local:8080', 'token com espaco 1234'),
    ).toMatchObject({ ok: false });
  });

  it('salva, carrega e limpa configurações no driver abstraído', async () => {
    const driver = createFakeDriver();
    expect(await loadSettings(driver)).toBeNull();

    const saved = await saveSettings(
      {
        baseUrl: 'https://hikid.local:8443/',
        token: 'test-token-placeholder-123456',
      },
      driver,
    );
    expect(saved.baseUrl).toBe('https://hikid.local:8443');

    expect(await loadSettings(driver)).toEqual({
      baseUrl: 'https://hikid.local:8443',
      token: 'test-token-placeholder-123456',
    });

    await clearSettings(driver);
    expect(await loadSettings(driver)).toBeNull();
  });
});
