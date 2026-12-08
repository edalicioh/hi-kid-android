import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  checkAuth,
  checkHealth,
  deleteSession,
  sendTurn,
} from '../services/apiClient';
import type { ServerConfig } from '../types/api';

const TEST_CONFIG: ServerConfig = {
  baseUrl: 'http://servidor.local:8080',
  token: 'test-token-placeholder-123456',
};

describe('apiClient', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('checkHealth chama GET /health normalizando barra final', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', service: 'hikid-api' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const result = await checkHealth('http://servidor.local:8080/', undefined, {
      fetchImpl: fetchMock,
    });

    expect(result).toEqual({ status: 'ok', service: 'hikid-api' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://servidor.local:8080/health',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('checkAuth retorna limites em 200 e lança ApiClientError em 401', async () => {
    const fetchOk = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'ok',
          authenticated: true,
          limits: {
            maxAudioBytes: 1_048_576,
            maxDurationMs: 10_000,
            turnTimeoutMs: 45_000,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const authOk = await checkAuth(TEST_CONFIG, undefined, { fetchImpl: fetchOk });
    expect(authOk.authenticated).toBe(true);
    expect(authOk.limits.maxDurationMs).toBe(10_000);
    expect(fetchOk).toHaveBeenCalledWith(
      'http://servidor.local:8080/api/v1/auth/check',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: `Bearer ${TEST_CONFIG.token}`,
        }),
      }),
    );

    const fetchUnauthorized = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Token de acesso inválido.',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      checkAuth(TEST_CONFIG, undefined, { fetchImpl: fetchUnauthorized }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Token de acesso inválido.',
    });
  });

  it('sendTurn envia multipart/form-data e parseia resposta 200', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          sessionId: '550e8400-e29b-41d4-a716-446655440000',
          transcript: 'Hello teacher!',
          replyText: 'Hello! How are you today?',
          audio: {
            mimeType: 'audio/wav',
            encoding: 'base64',
            data: 'UklGRg==',
          },
          attribution: {
            tts: 'Kyutai pocket-tts (CC-BY-4.0)',
          },
          timingsMs: {
            stt: 1200,
            llm: 500,
            tts: 1500,
            total: 3200,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const audioBlob = new Blob(['fake-audio-bytes'], { type: 'audio/webm' });
    const result = await sendTurn(
      TEST_CONFIG,
      {
        audioBlob,
        filename: 'recording.webm',
        sessionId: '550e8400-e29b-41d4-a716-446655440000',
        durationMs: 1450,
      },
      undefined,
      { fetchImpl: fetchMock },
    );

    expect(result.transcript).toBe('Hello teacher!');
    expect(result.replyText).toBe('Hello! How are you today?');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    const sentForm = init.body as FormData;
    expect(sentForm.get('sessionId')).toBe('550e8400-e29b-41d4-a716-446655440000');
    expect(sentForm.get('durationMs')).toBe('1450');
    expect(sentForm.get('audio')).toBeInstanceOf(File);
  });

  it.each([
    [400, 'INVALID_AUDIO', 'Áudio inválido ou corrompido.'],
    [413, 'AUDIO_TOO_LARGE', 'O áudio ultrapassa o limite de 1 MB.'],
    [502, 'STT_UNAVAILABLE', 'Serviço de transcrição indisponível.'],
    [504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido no servidor.'],
  ])(
    'sendTurn mapeia erro HTTP %i (%s) em ApiClientError',
    async (status, code, message) => {
      const fetchMock = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code, message } }), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      await expect(
        sendTurn(
          TEST_CONFIG,
          {
            audioBlob: new Blob(['abc'], { type: 'audio/webm' }),
            filename: 'recording.webm',
          },
          undefined,
          { fetchImpl: fetchMock },
        ),
      ).rejects.toEqual(new ApiClientError(status, code, message));
    },
  );

  it('sendTurn aborta com erro TIMEOUT (504) quando ultrapassa timeoutMs', async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted', 'AbortError'));
          });
        }),
    );

    const turnPromise = sendTurn(
      TEST_CONFIG,
      {
        audioBlob: new Blob(['abc'], { type: 'audio/webm' }),
        filename: 'recording.webm',
        timeoutMs: 500,
      },
      undefined,
      { fetchImpl: fetchMock },
    );

    const assertion = expect(turnPromise).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 504,
      code: 'TIMEOUT',
    });

    await vi.advanceTimersByTimeAsync(500);
    await assertion;
  });

  it('deleteSession aceita 204 e propaga ApiClientError em falha', async () => {
    const fetchNoContent = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));

    await expect(
      deleteSession(
        TEST_CONFIG,
        '550e8400-e29b-41d4-a716-446655440000',
        undefined,
        { fetchImpl: fetchNoContent },
      ),
    ).resolves.toBeUndefined();

    const fetchError = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'INVALID_SESSION_ID',
            message: 'Identificador de sessão inválido.',
          },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      deleteSession(TEST_CONFIG, 'invalido', undefined, { fetchImpl: fetchError }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_SESSION_ID',
      message: 'Identificador de sessão inválido.',
    });
  });
});
