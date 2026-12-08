import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/errors.js';
import { M52Client } from '../src/providers/m52Client.js';
import { OllamaClient } from '../src/providers/ollamaClient.js';
import { SessionStore } from '../src/session/sessionStore.js';

describe('M52Client, OllamaClient e SessionStore', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('M52Client transcreve via POST 202 + polling com result stringificado', async () => {
    const client = new M52Client({
      baseUrl: 'http://127.0.0.1:18000',
      apiKey: 'secret-m52-key-never-leak',
      sttModel: 'tiny-q5_1',
      ttsModel: 'pocket-tts',
      ttsVoice: 'alba',
      pollIntervalMs: 1
    });

    const calls: Array<{ url: string; method: string; apiKey: string | null }> = [];
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? 'GET', apiKey: headers.get('x-api-key') });

      if (url.endsWith('/api/v1/stt/transcribe')) {
        return new Response(JSON.stringify({ id: 'job-stt-1', status: 'pending' }), { status: 202 });
      }
      if (url.endsWith('/api/v1/jobs/job-stt-1')) {
        return new Response(
          JSON.stringify({
            id: 'job-stt-1',
            status: 'completed',
            result: JSON.stringify({ text: 'Hello English pal!' })
          }),
          { status: 200 }
        );
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const result = await client.transcribe({
      audioBuffer: Buffer.from('RIFF1234WAVE'),
      filename: 'test.wav',
      mimetype: 'audio/wav',
      signal: AbortSignal.timeout(2000)
    });

    expect(result.text).toBe('Hello English pal!');
    expect(calls).toHaveLength(2);
    expect(calls[0]?.apiKey).toBe('secret-m52-key-never-leak');
  });

  it('M52Client sintetiza TTS via POST 202 + polling + download e nao vaza segredo em erro 401', async () => {
    const client = new M52Client({
      baseUrl: 'http://127.0.0.1:18000',
      apiKey: 'secret-m52-key-never-leak',
      sttModel: 'tiny-q5_1',
      ttsModel: 'pocket-tts',
      ttsVoice: 'alba',
      pollIntervalMs: 1
    });

    const wavBytes = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'latin1');
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/tts/generate')) {
        return new Response(JSON.stringify({ id: 'job-tts-1', status: 'pending' }), { status: 202 });
      }
      if (url.endsWith('/api/v1/jobs/job-tts-1')) {
        return new Response(
          JSON.stringify({
            id: 'job-tts-1',
            status: 'completed',
            result: { files: [{ file_id: 'file-wav-1' }] }
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/api/v1/files/file-wav-1/content')) {
        return new Response(wavBytes, { status: 200 });
      }
      return new Response('bad', { status: 500 });
    }) as typeof fetch;

    const tts = await client.synthesize({ text: 'Hello!', signal: AbortSignal.timeout(2000) });
    expect(tts.mimeType).toBe('audio/wav');
    expect(tts.audioBuffer.equals(wavBytes)).toBe(true);

    // Erro 401 nao deve vazar chave nem URL
    globalThis.fetch = vi.fn(async () => new Response('Unauthorized', { status: 401 })) as typeof fetch;
    await expect(
      client.synthesize({ text: 'Hello!', signal: AbortSignal.timeout(2000) })
    ).rejects.toMatchObject({
      code: 'TTS_UNAVAILABLE',
      statusCode: 502
    });
  });

  it('OllamaClient envia system prompt infantil + historico + keep_alive e trata erro HTTP', async () => {
    const client = new OllamaClient({
      baseUrl: 'http://127.0.0.1:11434',
      model: 'qwen2.5:1.5b',
      keepAlive: '10m'
    });

    let sentBody: Record<string, unknown> | null = null;
    globalThis.fetch = vi.fn(async (_input, init) => {
      sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ message: { content: 'Great job! What color is the dog?' } }),
        { status: 200 }
      );
    }) as typeof fetch;

    const res = await client.generateReply({
      history: [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello! How are you?' }
      ],
      userText: 'I saw a dog.',
      signal: AbortSignal.timeout(2000)
    });

    expect(res.replyText).toBe('Great job! What color is the dog?');
    expect(sentBody?.model).toBe('qwen2.5:1.5b');
    expect(sentBody?.keep_alive).toBe('10m');
    expect(sentBody?.stream).toBe(false);
    const msgs = sentBody?.messages as Array<{ role: string; content: string }>;
    expect(msgs).toHaveLength(4);
    expect(msgs[0]?.role).toBe('system');
    expect(msgs[0]?.content).toContain('Never ask for personal information');

    globalThis.fetch = vi.fn(async () => new Response('error', { status: 503 })) as typeof fetch;
    await expect(
      client.generateReply({ history: [], userText: 'Hi', signal: AbortSignal.timeout(2000) })
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('SessionStore aplica TTL, limite de turnos e eviction LRU', () => {
    const store = new SessionStore({ ttlMs: 1000, maxTurns: 2, maxSessions: 2 });
    store.appendTurn('s1', 'u1', 'a1', 100);
    store.appendTurn('s1', 'u2', 'a2', 200);
    store.appendTurn('s1', 'u3', 'a3', 300);

    // maxTurns = 2 -> apenas 4 mensagens mais recentes
    const msgsS1 = store.getMessages('s1', 350);
    expect(msgsS1).toHaveLength(4);
    expect(msgsS1[0]?.content).toBe('u2');

    // LRU: s1 foi tocada em 350; s2 entra em 400; s3 entra em 450 -> s1 (mais antiga? nao, s1 foi tocada antes de s2!)
    store.appendTurn('s2', 'x1', 'y1', 400);
    store.appendTurn('s3', 'z1', 'w1', 450);
    expect(store.size(460)).toBe(2);
    expect(store.getMessages('s1', 460)).toEqual([]);
    expect(store.getMessages('s2', 460)).toHaveLength(2);
    expect(store.getMessages('s3', 460)).toHaveLength(2);

    // Expiracao TTL (> 1000 ms depois)
    expect(store.getMessages('s2', 2000)).toEqual([]);
    expect(store.size(2000)).toBe(0);
  });

  it('M52Client trata JSON malformado no POST, no polling e no campo result como ApiError 502', async () => {
    const client = new M52Client({
      baseUrl: 'http://127.0.0.1:18000',
      apiKey: 'secret-m52-key-never-leak',
      sttModel: 'tiny-q5_1',
      ttsModel: 'pocket-tts',
      ttsVoice: 'alba',
      pollIntervalMs: 1
    });

    // 1. JSON malformado no POST /api/v1/stt/transcribe
    globalThis.fetch = vi.fn(async () => new Response('{invalid-json', { status: 202 })) as typeof fetch;
    await expect(
      client.transcribe({
        audioBuffer: Buffer.from('RIFF1234WAVE'),
        filename: 'test.wav',
        mimetype: 'audio/wav',
        signal: AbortSignal.timeout(2000)
      })
    ).rejects.toMatchObject({ statusCode: 502, code: 'STT_UNAVAILABLE' });

    // 2. JSON malformado no POST /api/v1/tts/generate
    globalThis.fetch = vi.fn(async () => new Response('{invalid-json', { status: 202 })) as typeof fetch;
    await expect(
      client.synthesize({ text: 'Hello!', signal: AbortSignal.timeout(2000) })
    ).rejects.toMatchObject({ statusCode: 502, code: 'TTS_UNAVAILABLE' });

    // 3. JSON malformado no GET /api/v1/jobs/:id
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/stt/transcribe')) {
        return new Response(JSON.stringify({ id: 'job-bad-poll', status: 'pending' }), { status: 202 });
      }
      return new Response('<html>not json</html>', { status: 200 });
    }) as typeof fetch;
    await expect(
      client.transcribe({
        audioBuffer: Buffer.from('RIFF1234WAVE'),
        filename: 'test.wav',
        mimetype: 'audio/wav',
        signal: AbortSignal.timeout(2000)
      })
    ).rejects.toMatchObject({ statusCode: 502, code: 'STT_UNAVAILABLE' });

    // 4. Campo result stringificado com JSON malformado
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/stt/transcribe')) {
        return new Response(JSON.stringify({ id: 'job-bad-result', status: 'pending' }), { status: 202 });
      }
      return new Response(
        JSON.stringify({ id: 'job-bad-result', status: 'completed', result: '{broken' }),
        { status: 200 }
      );
    }) as typeof fetch;
    await expect(
      client.transcribe({
        audioBuffer: Buffer.from('RIFF1234WAVE'),
        filename: 'test.wav',
        mimetype: 'audio/wav',
        signal: AbortSignal.timeout(2000)
      })
    ).rejects.toMatchObject({ statusCode: 502, code: 'STT_UNAVAILABLE' });
  });

  it('M52Client falha imediatamente em pollJob quando status e cancelled ou canceled', async () => {
    const client = new M52Client({
      baseUrl: 'http://127.0.0.1:18000',
      apiKey: 'secret-m52-key-never-leak',
      sttModel: 'tiny-q5_1',
      ttsModel: 'pocket-tts',
      ttsVoice: 'alba',
      pollIntervalMs: 1
    });

    const sttFetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/stt/transcribe')) {
        return new Response(JSON.stringify({ id: 'job-cancelled', status: 'pending' }), { status: 202 });
      }
      return new Response(JSON.stringify({ id: 'job-cancelled', status: 'cancelled' }), { status: 200 });
    });
    globalThis.fetch = sttFetch as unknown as typeof fetch;
    await expect(
      client.transcribe({
        audioBuffer: Buffer.from('RIFF1234WAVE'),
        filename: 'test.wav',
        mimetype: 'audio/wav',
        signal: AbortSignal.timeout(2000)
      })
    ).rejects.toMatchObject({ statusCode: 502, code: 'STT_UNAVAILABLE' });
    expect(sttFetch).toHaveBeenCalledTimes(2);

    const ttsFetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/tts/generate')) {
        return new Response(JSON.stringify({ id: 'job-canceled', status: 'pending' }), { status: 202 });
      }
      return new Response(JSON.stringify({ id: 'job-canceled', status: 'canceled' }), { status: 200 });
    });
    globalThis.fetch = ttsFetch as unknown as typeof fetch;
    await expect(
      client.synthesize({ text: 'Hi!', signal: AbortSignal.timeout(2000) })
    ).rejects.toMatchObject({ statusCode: 502, code: 'TTS_UNAVAILABLE' });
    expect(ttsFetch).toHaveBeenCalledTimes(2);
  });

  it('OllamaClient trata JSON malformado como 502 LLM_UNAVAILABLE e aborto na leitura como 504 UPSTREAM_TIMEOUT', async () => {
    const client = new OllamaClient({
      baseUrl: 'http://127.0.0.1:11434',
      model: 'qwen2.5:1.5b',
      keepAlive: '10m'
    });

    globalThis.fetch = vi.fn(async () => new Response('{not-json', { status: 200 })) as typeof fetch;
    await expect(
      client.generateReply({ history: [], userText: 'Hi', signal: AbortSignal.timeout(2000) })
    ).rejects.toMatchObject({ statusCode: 502, code: 'LLM_UNAVAILABLE' });

    globalThis.fetch = vi.fn(async () => {
      const abortErr = new Error('The operation was aborted.');
      abortErr.name = 'AbortError';
      return {
        ok: true,
        json: async () => {
          throw abortErr;
        }
      } as unknown as Response;
    }) as typeof fetch;
    await expect(
      client.generateReply({ history: [], userText: 'Hi', signal: AbortSignal.timeout(2000) })
    ).rejects.toMatchObject({ statusCode: 504, code: 'UPSTREAM_TIMEOUT' });

    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => {
        throw new Error('Unexpected stream failure');
      }
    }) as unknown as Response) as typeof fetch;
    await expect(
      client.generateReply({ history: [], userText: 'Hi', signal: AbortSignal.timeout(2000) })
    ).rejects.toMatchObject({ statusCode: 502, code: 'LLM_UNAVAILABLE' });
  });
});
