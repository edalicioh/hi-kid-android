import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { ApiError } from '../src/errors.js';
import type { Providers } from '../src/providers/types.js';
import { validateAudioBuffer } from '../src/utils/audioValidation.js';

const execFileAsync = promisify(execFile);

function createTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: 8080,
    host: '127.0.0.1',
    apiToken: 'test-token-with-sufficient-length-1234',
    corsOrigins: ['http://localhost'],
    m52BaseUrl: 'http://127.0.0.1:18000',
    m52ApiKey: 'secret-m52-key-never-log',
    m52SttModel: 'tiny-q5_1',
    m52TtsModel: 'pocket-tts',
    m52TtsVoice: 'alba',
    m52PollIntervalMs: 5,
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'qwen2.5:1.5b',
    ollamaKeepAlive: '10m',
    maxAudioBytes: 2048,
    maxDurationMs: 10_000,
    turnTimeoutMs: 5_000,
    sessionTtlMs: 60_000,
    sessionMaxTurns: 6,
    sessionMaxCount: 20,
    rateLimitPerMin: 20,
    ...overrides
  };
}

function makeFakeWavBuffer(size = 256): Buffer {
  const buf = Buffer.alloc(size, 0x11);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(size - 8, 4);
  buf.write('WAVE', 8, 'ascii');
  return buf;
}

function makeFakeM4aBuffer(size = 256): Buffer {
  const buf = Buffer.alloc(size, 0x22);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('M4A ', 8, 'ascii');
  return buf;
}

function makeFakeWebmBuffer(size = 256): Buffer {
  const buf = Buffer.alloc(size, 0x33);
  buf[0] = 0x1a;
  buf[1] = 0x45;
  buf[2] = 0xdf;
  buf[3] = 0xa3;
  return buf;
}

function makeFakeOggBuffer(size = 256): Buffer {
  const buf = Buffer.alloc(size, 0x44);
  buf.write('OggS', 0, 'ascii');
  return buf;
}

function makeFakeAacAdtsBuffer(size = 256): Buffer {
  const buf = Buffer.alloc(size, 0x55);
  buf[0] = 0xff;
  buf[1] = 0xf1;
  return buf;
}

function makeMultipartBody(params: {
  fields?: Record<string, string>;
  file?: { fieldname: string; filename: string; contentType: string; data: Buffer };
}): { payload: Buffer; contentType: string } {
  const boundary = '----HiKidTestBoundary7d9';
  const chunks: Buffer[] = [];

  for (const [key, value] of Object.entries(params.fields ?? {})) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
        'utf8'
      )
    );
  }

  if (params.file) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${params.file.fieldname}"; filename="${params.file.filename}"\r\nContent-Type: ${params.file.contentType}\r\n\r\n`,
        'utf8'
      )
    );
    chunks.push(params.file.data);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`
  };
}

function createMockProviders(overrides: Partial<Providers> = {}): Providers {
  const outputWav = makeFakeWavBuffer(180);
  return {
    stt: {
      transcribe: async () => ({ text: 'Hello Buddy! I like dogs.' })
    },
    llm: {
      generateReply: async () => ({
        replyText: 'That is **awesome**! 🐾 What is your favorite dog color?'
      })
    },
    tts: {
      synthesize: async () => ({
        audioBuffer: Buffer.from(outputWav),
        mimeType: 'audio/wav'
      })
    },
    ...overrides
  };
}

describe('HiKid API V1', () => {
  const appsToClose: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const a = appsToClose.pop();
      if (a) await a.close();
    }
  });

  it('GET /health retorna 200 sem expor segredos ou URLs internas', async () => {
    const config = createTestConfig();
    const app = buildApp({ config, providers: createMockProviders(), disableLogging: true });
    appsToClose.push(app);

    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', service: 'hikid-api' });
    expect(res.body).not.toContain(config.apiToken);
    expect(res.body).not.toContain(config.m52ApiKey);
    expect(res.body).not.toContain(config.m52BaseUrl);
  });

  it('GET /api/v1/auth/check exige Bearer token valido', async () => {
    const config = createTestConfig();
    const app = buildApp({ config, providers: createMockProviders(), disableLogging: true });
    appsToClose.push(app);

    const noAuth = await app.inject({ method: 'GET', url: '/api/v1/auth/check' });
    expect(noAuth.statusCode).toBe(401);
    expect(noAuth.json().error.code).toBe('UNAUTHORIZED');

    const badAuth = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/check',
      headers: { authorization: 'Bearer wrong-token' }
    });
    expect(badAuth.statusCode).toBe(401);

    const okAuth = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/check',
      headers: { authorization: `Bearer ${config.apiToken}` }
    });
    expect(okAuth.statusCode).toBe(200);
    expect(okAuth.json()).toEqual({
      status: 'ok',
      authenticated: true,
      limits: {
        maxAudioBytes: config.maxAudioBytes,
        maxDurationMs: config.maxDurationMs,
        turnTimeoutMs: config.turnTimeoutMs
      }
    });
  });

  it('POST /api/v1/turns processa WAV e M4A, sanitiza resposta e zera audio em memoria', async () => {
    const config = createTestConfig();
    let seenBuffer: Buffer | null = null;
    const providers = createMockProviders({
      stt: {
        transcribe: async (input) => {
          seenBuffer = input.audioBuffer;
          return { text: 'Hello Buddy!' };
        }
      }
    });
    const app = buildApp({ config, providers, disableLogging: true });
    appsToClose.push(app);

    const wavBody = makeMultipartBody({
      fields: { durationMs: '1800' },
      file: {
        fieldname: 'audio',
        filename: 'speech.wav',
        contentType: 'audio/wav',
        data: makeFakeWavBuffer(240)
      }
    });

    const res1 = await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: {
        authorization: `Bearer ${config.apiToken}`,
        'content-type': wavBody.contentType
      },
      payload: wavBody.payload
    });

    expect(res1.statusCode).toBe(200);
    const json1 = res1.json();
    expect(json1.sessionId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(json1.transcript).toBe('Hello Buddy!');
    expect(json1.replyText).toBe('That is awesome! What is your favorite dog color?');
    expect(json1.audio.mimeType).toBe('audio/wav');
    expect(json1.audio.encoding).toBe('base64');
    expect(Buffer.from(json1.audio.data, 'base64').subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(json1.attribution.tts).toContain('CC-BY-4.0');
    expect(seenBuffer).not.toBeNull();
    expect(seenBuffer!.every((b) => b === 0)).toBe(true);

    const m4aBody = makeMultipartBody({
      fields: { sessionId: json1.sessionId },
      file: {
        fieldname: 'audio',
        filename: 'speech.m4a',
        contentType: 'audio/mp4',
        data: makeFakeM4aBuffer(220)
      }
    });

    const res2 = await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: {
        authorization: `Bearer ${config.apiToken}`,
        'content-type': m4aBody.contentType
      },
      payload: m4aBody.payload
    });
    expect(res2.statusCode).toBe(200);
    expect(res2.json().sessionId).toBe(json1.sessionId);
  });

  it('mantem historico em sessao e limpa completamente apos DELETE /api/v1/sessions/:sessionId', async () => {
    const config = createTestConfig();
    const seenHistories: Array<number> = [];
    const providers = createMockProviders({
      llm: {
        generateReply: async (input) => {
          seenHistories.push(input.history.length);
          return { replyText: 'Nice to talk with you!' };
        }
      }
    });
    const app = buildApp({ config, providers, disableLogging: true });
    appsToClose.push(app);

    const sessionId = '550e8400-e29b-41d4-a716-446655440000';
    const mp = makeMultipartBody({
      fields: { sessionId },
      file: {
        fieldname: 'audio',
        filename: 'a.m4a',
        contentType: 'audio/m4a',
        data: makeFakeM4aBuffer(200)
      }
    });

    await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/sessions/${sessionId}`,
      headers: { authorization: `Bearer ${config.apiToken}` }
    });
    expect(delRes.statusCode).toBe(204);

    await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });

    expect(seenHistories).toEqual([0, 2, 0]);
  });

  it('valida arquivo ausente, magic bytes invalidos, duracao e tamanho excessivo (413)', async () => {
    const config = createTestConfig({ maxAudioBytes: 512 });
    const app = buildApp({ config, providers: createMockProviders(), disableLogging: true });
    appsToClose.push(app);

    // Sem arquivo
    const noFile = makeMultipartBody({ fields: { durationMs: '1000' } });
    const rNoFile = await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': noFile.contentType },
      payload: noFile.payload
    });
    expect(rNoFile.statusCode).toBe(400);
    expect(rNoFile.json().error.code).toBe('INVALID_AUDIO');

    // Magic bytes falsos
    const fakeBytes = makeMultipartBody({
      file: {
        fieldname: 'audio',
        filename: 'fake.wav',
        contentType: 'audio/wav',
        data: Buffer.from('NOT_A_WAV_FILE_JUST_PLAIN_TEXT_PADDING_'.repeat(4))
      }
    });
    const rFake = await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': fakeBytes.contentType },
      payload: fakeBytes.payload
    });
    expect(rFake.statusCode).toBe(400);
    expect(rFake.json().error.code).toBe('INVALID_AUDIO');

    // Duracao > 10s
    const tooLong = makeMultipartBody({
      fields: { durationMs: '15000' },
      file: {
        fieldname: 'audio',
        filename: 'ok.wav',
        contentType: 'audio/wav',
        data: makeFakeWavBuffer(200)
      }
    });
    const rLong = await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': tooLong.contentType },
      payload: tooLong.payload
    });
    expect(rLong.statusCode).toBe(400);
    expect(rLong.json().error.code).toBe('AUDIO_TOO_LONG');

    // Arquivo > maxAudioBytes -> 413
    const tooBig = makeMultipartBody({
      file: {
        fieldname: 'audio',
        filename: 'big.wav',
        contentType: 'audio/wav',
        data: makeFakeWavBuffer(1024)
      }
    });
    const rBig = await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': tooBig.contentType },
      payload: tooBig.payload
    });
    expect(rBig.statusCode).toBe(413);
    expect(rBig.json().error.code).toBe('AUDIO_TOO_LARGE');
  });

  it('trata transcricao vazia, falhas de STT/LLM/TTS (502) e timeout (504) sem corromper sessao', async () => {
    const config = createTestConfig();
    const sessionId = '550e8400-e29b-41d4-a716-446655440001';
    const mp = makeMultipartBody({
      fields: { sessionId },
      file: {
        fieldname: 'audio',
        filename: 'a.wav',
        contentType: 'audio/wav',
        data: makeFakeWavBuffer(200)
      }
    });

    // Empty transcript
    const appEmpty = buildApp({
      config,
      providers: createMockProviders({ stt: { transcribe: async () => ({ text: ' ' }) } }),
      disableLogging: true
    });
    appsToClose.push(appEmpty);
    const rEmpty = await appEmpty.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });
    expect(rEmpty.statusCode).toBe(400);
    expect(rEmpty.json().error.code).toBe('EMPTY_TRANSCRIPT');

    // LLM failure + recovery check (history stays 0)
    let shouldFailLlm = true;
    let historyOnNextCall = -1;
    const appRecover = buildApp({
      config,
      providers: createMockProviders({
        llm: {
          generateReply: async (input) => {
            historyOnNextCall = input.history.length;
            if (shouldFailLlm) {
              throw new ApiError(502, 'LLM_UNAVAILABLE', 'LLM indisponivel');
            }
            return { replyText: 'Hello again!' };
          }
        }
      }),
      disableLogging: true
    });
    appsToClose.push(appRecover);

    const rFail = await appRecover.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });
    expect(rFail.statusCode).toBe(502);
    expect(rFail.json().error.code).toBe('LLM_UNAVAILABLE');

    shouldFailLlm = false;
    const rRecover = await appRecover.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });
    expect(rRecover.statusCode).toBe(200);
    expect(historyOnNextCall).toBe(0);

    // Timeout 504
    const appTimeout = buildApp({
      config,
      providers: createMockProviders({
        tts: {
          synthesize: async () => {
            throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo esgotado');
          }
        }
      }),
      disableLogging: true
    });
    appsToClose.push(appTimeout);
    const rTimeout = await appTimeout.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });
    expect(rTimeout.statusCode).toBe(504);
    expect(rTimeout.json().error.code).toBe('UPSTREAM_TIMEOUT');
  });

  it('bloqueia concorrencia simultanea (409) e excesso de requisicoes (429)', async () => {
    const config = createTestConfig({ rateLimitPerMin: 2 });
    let releaseFirstTurn!: () => void;
    const firstTurnGate = new Promise<void>((resolve) => {
      releaseFirstTurn = resolve;
    });

    const app = buildApp({
      config,
      providers: createMockProviders({
        stt: {
          transcribe: async () => {
            await firstTurnGate;
            return { text: 'Hi there!' };
          }
        }
      }),
      disableLogging: true
    });
    appsToClose.push(app);

    const sessionId = '550e8400-e29b-41d4-a716-446655440002';
    const mp = makeMultipartBody({
      fields: { sessionId },
      file: {
        fieldname: 'audio',
        filename: 'a.wav',
        contentType: 'audio/wav',
        data: makeFakeWavBuffer(200)
      }
    });

    const p1 = app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });

    await new Promise((r) => setTimeout(r, 20));
    const rConcurrent = await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });
    expect(rConcurrent.statusCode).toBe(409);
    expect(rConcurrent.json().error.code).toBe('SESSION_BUSY');

    releaseFirstTurn();
    const r1 = await p1;
    expect(r1.statusCode).toBe(200);

    // Third request within same minute hits rate limit (limit = 2)
    const rRateLimited = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/check',
      headers: { authorization: `Bearer ${config.apiToken}` }
    });
    expect(rRateLimited.statusCode).toBe(429);
    expect(rRateLimited.json().error.code).toBe('RATE_LIMITED');
  });

  it('auditoria de logs (RNF-02/RNF-09): nunca registra tokens, transcricoes ou respostas', async () => {
    const config = createTestConfig();
    const logChunks: string[] = [];
    const logStream = new PassThrough();
    logStream.on('data', (chunk: Buffer) => {
      logChunks.push(chunk.toString('utf8'));
    });

    const secretTranscript = 'UNIQUE_CHILD_TRANSCRIPT_PHRASE_XYZ';
    const secretReply = 'UNIQUE_ASSISTANT_REPLY_PHRASE_ABC';
    const app = buildApp({
      config,
      providers: createMockProviders({
        stt: { transcribe: async () => ({ text: secretTranscript }) },
        llm: { generateReply: async () => ({ replyText: secretReply }) }
      }),
      logStream
    });
    appsToClose.push(app);

    const mp = makeMultipartBody({
      file: {
        fieldname: 'audio',
        filename: 'a.wav',
        contentType: 'audio/wav',
        data: makeFakeWavBuffer(200)
      }
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/turns',
      headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
      payload: mp.payload
    });
    expect(res.statusCode).toBe(200);

    const logsText = logChunks.join('');
    expect(logsText.length).toBeGreaterThan(0);
    expect(logsText).not.toContain(config.apiToken);
    expect(logsText).not.toContain(config.m52ApiKey);
    expect(logsText).not.toContain(secretTranscript);
    expect(logsText).not.toContain(secretReply);
  });

  it('CORS preflight OPTIONS responde 204 nas rotas v1 para origens permitidas sem Authorization e nao gera 500 para origem nao autorizada', async () => {
    const defaultCfg = loadConfig({
      HIKID_API_TOKEN: 'test-token-with-sufficient-length-1234',
      M52_BASE_URL: 'http://127.0.0.1:18000',
      M52_API_KEY: 'secret-m52-key-never-log'
    });
    const app = buildApp({ config: defaultCfg, providers: createMockProviders(), disableLogging: true });
    appsToClose.push(app);

    const expectedOrigins = [
      'http://localhost',
      'capacitor://localhost',
      'https://localhost',
      'http://localhost:5173',
      'http://127.0.0.1:5173'
    ];
    expect(defaultCfg.corsOrigins).toEqual(expectedOrigins);

    const v1Routes = [
      { url: '/api/v1/auth/check', method: 'GET' },
      { url: '/api/v1/turns', method: 'POST' },
      { url: '/api/v1/sessions/550e8400-e29b-41d4-a716-446655440000', method: 'DELETE' }
    ];

    for (const origin of expectedOrigins) {
      for (const route of v1Routes) {
        const res = await app.inject({
          method: 'OPTIONS',
          url: route.url,
          headers: {
            origin,
            'access-control-request-method': route.method,
            'access-control-request-headers': 'authorization, content-type'
          }
        });
        expect(res.statusCode).toBe(204);
        expect(res.headers['access-control-allow-origin']).toBe(origin);
        expect(String(res.headers['access-control-allow-headers'])).toContain('Authorization');
      }
    }

    // Preflight sem Access-Control-Request-Method (strictPreflight: false)
    const relaxedPreflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/turns',
      headers: {
        origin: 'https://localhost',
        'access-control-request-headers': 'authorization, content-type'
      }
    });
    expect(relaxedPreflight.statusCode).toBe(204);
    expect(relaxedPreflight.headers['access-control-allow-origin']).toBe('https://localhost');

    // Origem nao autorizada nao gera 500 e nao emite Access-Control-Allow-Origin
    const untrustedOptions = await app.inject({
      method: 'OPTIONS',
      url: '/api/v1/auth/check',
      headers: {
        origin: 'http://untrusted.example.com',
        'access-control-request-method': 'GET'
      }
    });
    expect(untrustedOptions.statusCode).not.toBe(500);
    expect(untrustedOptions.headers['access-control-allow-origin']).toBeUndefined();

    const untrustedGet = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/check',
      headers: {
        origin: 'http://untrusted.example.com',
        authorization: `Bearer ${defaultCfg.apiToken}`
      }
    });
    expect(untrustedGet.statusCode).toBe(200);
    expect(untrustedGet.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('DELETE /api/v1/sessions/:sessionId retorna 400 INVALID_SESSION_ID para ID invalido', async () => {
    const config = createTestConfig();
    const app = buildApp({ config, providers: createMockProviders(), disableLogging: true });
    appsToClose.push(app);

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/v1/sessions/id-invalido',
      headers: { authorization: `Bearer ${config.apiToken}` }
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVALID_SESSION_ID');
  });

  it('valida magic bytes binarios para .webm, .ogg e .aac (ADTS) alem de .wav e .m4a', async () => {
    expect(() =>
      validateAudioBuffer({
        buffer: makeFakeWebmBuffer(200),
        filename: 'voice.webm',
        mimetype: 'audio/webm',
        maxAudioBytes: 2048
      })
    ).not.toThrow();

    expect(() =>
      validateAudioBuffer({
        buffer: makeFakeOggBuffer(200),
        filename: 'voice.ogg',
        mimetype: 'audio/ogg',
        maxAudioBytes: 2048
      })
    ).not.toThrow();

    expect(() =>
      validateAudioBuffer({
        buffer: makeFakeAacAdtsBuffer(200),
        filename: 'voice.aac',
        mimetype: 'audio/aac',
        maxAudioBytes: 2048
      })
    ).not.toThrow();

    const config = createTestConfig();
    const app = buildApp({ config, providers: createMockProviders(), disableLogging: true });
    appsToClose.push(app);

    for (const sample of [
      { filename: 'a.webm', contentType: 'audio/webm', data: makeFakeWebmBuffer(200) },
      { filename: 'a.ogg', contentType: 'audio/ogg', data: makeFakeOggBuffer(200) },
      { filename: 'a.aac', contentType: 'audio/aac', data: makeFakeAacAdtsBuffer(200) }
    ]) {
      const mp = makeMultipartBody({
        file: { fieldname: 'audio', ...sample }
      });
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/turns',
        headers: { authorization: `Bearer ${config.apiToken}`, 'content-type': mp.contentType },
        payload: mp.payload
      });
      expect(res.statusCode).toBe(200);
    }
  });

  it('loadConfig valida segredos curtos, URLs invalidas/nao-HTTP e inteiros nao positivos', () => {
    const validBaseEnv: NodeJS.ProcessEnv = {
      HIKID_API_TOKEN: 'valid-api-token-123456',
      M52_BASE_URL: 'http://127.0.0.1:8000',
      M52_API_KEY: 'valid-m52-key'
    };

    expect(() =>
      loadConfig({ ...validBaseEnv, HIKID_API_TOKEN: 'short-token' })
    ).toThrow(/HIKID_API_TOKEN/);

    expect(() =>
      loadConfig({ ...validBaseEnv, M52_API_KEY: '1234567' })
    ).toThrow(/M52_API_KEY/);

    expect(() =>
      loadConfig({ ...validBaseEnv, M52_BASE_URL: 'not-a-valid-url' })
    ).toThrow(/M52_BASE_URL/);

    expect(() =>
      loadConfig({ ...validBaseEnv, M52_BASE_URL: 'ftp://m52.local:8000' })
    ).toThrow(/http ou https/);

    expect(() =>
      loadConfig({ ...validBaseEnv, OLLAMA_BASE_URL: 'ws://ollama:11434' })
    ).toThrow(/OLLAMA_BASE_URL/);

    expect(() =>
      loadConfig({ ...validBaseEnv, HIKID_PORT: '0' })
    ).toThrow(/HIKID_PORT/);

    expect(() =>
      loadConfig({ ...validBaseEnv, MAX_AUDIO_BYTES: '-10' })
    ).toThrow(/MAX_AUDIO_BYTES/);

    expect(() =>
      loadConfig({ ...validBaseEnv, RATE_LIMIT_PER_MIN: '1.5' })
    ).toThrow(/RATE_LIMIT_PER_MIN/);
  });

  it('verify-f26.mjs valida servidor efemero sem vazar token, transcript ou replyText', async () => {
    const secretToken = 'super-secret-verify-f26-token-98765';
    const secretTranscript = 'PRIVATE_TRANSCRIPT_DO_NOT_LEAK_777';
    const secretReply = 'PRIVATE_REPLY_TEXT_DO_NOT_LEAK_888';

    const config = createTestConfig({
      apiToken: secretToken,
      maxAudioBytes: 2048,
      rateLimitPerMin: 50
    });
    const app = buildApp({
      config,
      providers: createMockProviders({
        stt: { transcribe: async () => ({ text: secretTranscript }) },
        llm: { generateReply: async () => ({ replyText: secretReply }) }
      }),
      disableLogging: true
    });
    appsToClose.push(app);

    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const scriptPath = path.resolve(process.cwd(), 'scripts', 'verify-f26.mjs');

    // Execucao sem --audio
    const noAudioRun = await execFileAsync(process.execPath, [scriptPath], {
      env: {
        ...process.env,
        HIKID_API_URL: address,
        HIKID_API_TOKEN: secretToken
      }
    });
    const noAudioOut = `${noAudioRun.stdout}\n${noAudioRun.stderr}`;
    expect(noAudioOut).toContain('GET /health -> status=200');
    expect(noAudioOut).toContain('Turno real de voz pulado');
    expect(noAudioOut).not.toContain(secretToken);
    expect(noAudioOut).not.toContain(secretTranscript);
    expect(noAudioOut).not.toContain(secretReply);

    // Execucao com --audio WAV sintetico
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hikid-f26-test-'));
    const wavPath = path.join(tmpDir, 'sample.wav');
    try {
      await fs.writeFile(wavPath, makeFakeWavBuffer(240));
      const withAudioRun = await execFileAsync(
        process.execPath,
        [scriptPath, '--audio', wavPath],
        {
          env: {
            ...process.env,
            HIKID_API_URL: address,
            HIKID_API_TOKEN: secretToken
          }
        }
      );
      const withAudioOut = `${withAudioRun.stdout}\n${withAudioRun.stderr}`;
      expect(withAudioOut).toContain('POST /api/v1/turns (audio real) -> status=200');
      expect(withAudioOut).toContain('validWavHeader=true');
      expect(withAudioOut).toContain('validAttribution=true');
      expect(withAudioOut).toContain('timingsMs=');
      expect(withAudioOut).not.toContain(secretToken);
      expect(withAudioOut).not.toContain(secretTranscript);
      expect(withAudioOut).not.toContain(secretReply);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
