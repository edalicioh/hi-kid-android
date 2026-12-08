import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyBaseLogger, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { Writable } from 'node:stream';
import type { AppConfig } from './config.js';
import { ApiError, isApiError } from './errors.js';
import type { Providers } from './providers/types.js';
import { verifyBearerToken } from './security/auth.js';
import { SessionConcurrencyGuard, SlidingWindowRateLimiter } from './security/rateLimiter.js';
import { ConversationService } from './services/conversationService.js';
import { SessionStore } from './session/sessionStore.js';
import { validateAudioBuffer, validateOptionalDurationMs } from './utils/audioValidation.js';

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface BuildAppOptions {
  config: AppConfig;
  providers: Providers;
  logStream?: Writable;
  disableLogging?: boolean;
}

/** Cria e configura a instancia Fastify com seguranca, limites e rotas da API V1. */
export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { config, providers, logStream, disableLogging } = options;

  const loggerOption: FastifyServerOptions['logger'] = disableLogging
    ? false
    : {
        level: 'info',
        ...(logStream ? { stream: logStream } : {}),
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers["x-api-key"]',
            'headers.authorization',
            'headers["x-api-key"]'
          ],
          remove: true
        }
      };

  const app = Fastify({ logger: loggerOption });

  const sessionStore = new SessionStore({
    ttlMs: config.sessionTtlMs,
    maxTurns: config.sessionMaxTurns,
    maxSessions: config.sessionMaxCount
  });
  const concurrencyGuard = new SessionConcurrencyGuard();
  const rateLimiter = new SlidingWindowRateLimiter(config.rateLimitPerMin);
  const conversationService = new ConversationService({
    providers,
    sessionStore,
    concurrencyGuard,
    turnTimeoutMs: config.turnTimeoutMs
  });

  app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || config.corsOrigins.includes('*') || config.corsOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    strictPreflight: false
  });

  app.register(multipart, {
    limits: {
      fileSize: config.maxAudioBytes,
      files: 1,
      fields: 5
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (isApiError(error)) {
      reply.code(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message
        }
      });
      return;
    }

    const fastifyErr = error as { code?: string; statusCode?: number };
    if (fastifyErr.code === 'FST_REQ_FILE_TOO_LARGE') {
      reply.code(413).send({
        error: {
          code: 'AUDIO_TOO_LARGE',
          message: 'O arquivo de audio excede o limite maximo permitido.'
        }
      });
      return;
    }

    if (fastifyErr.code?.startsWith('FST_MULTIPART')) {
      reply.code(400).send({
        error: {
          code: 'INVALID_AUDIO',
          message: 'Requisicao multipart de audio invalida.'
        }
      });
      return;
    }

    if (fastifyErr.statusCode === 400) {
      reply.code(400).send({
        error: {
          code: 'INVALID_AUDIO',
          message: 'Dados da requisicao invalidos.'
        }
      });
      return;
    }

    (request.log as FastifyBaseLogger).error({ statusCode: 500, code: 'INTERNAL_ERROR' });
    reply.code(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Erro interno ao processar a solicitacao.'
      }
    });
  });

  app.get('/health', async () => ({
    status: 'ok',
    service: 'hikid-api'
  }));

  app.register(async (v1) => {
    v1.addHook('onRequest', async (request) => {
      if (request.method === 'OPTIONS') {
        return;
      }
      if (!verifyBearerToken(request.headers.authorization, config.apiToken)) {
        throw new ApiError(
          401,
          'UNAUTHORIZED',
          'Credencial de acesso ausente ou invalida.'
        );
      }
      rateLimiter.check(request.ip || 'client');
    });

    v1.get('/auth/check', async () => ({
      status: 'ok',
      authenticated: true,
      limits: {
        maxAudioBytes: config.maxAudioBytes,
        maxDurationMs: config.maxDurationMs,
        turnTimeoutMs: config.turnTimeoutMs
      }
    }));

    v1.post('/turns', async (request) => {
      if (!request.isMultipart()) {
        throw new ApiError(
          400,
          'INVALID_AUDIO',
          'Envie o audio usando multipart/form-data.'
        );
      }

      let audioBuffer: Buffer | null = null;
      let filename = 'recording.m4a';
      let mimetype = '';
      let sessionIdRaw: string | undefined;
      let durationRaw: string | undefined;

      try {
        for await (const part of request.parts()) {
          if (part.type === 'file') {
            if (part.fieldname !== 'audio') {
              part.file.resume();
              continue;
            }
            const buf = await part.toBuffer();
            if (part.file.truncated) {
              buf.fill(0);
              throw new ApiError(
                413,
                'AUDIO_TOO_LARGE',
                'O arquivo de audio excede o limite maximo permitido.'
              );
            }
            audioBuffer = buf;
            filename = part.filename || filename;
            mimetype = part.mimetype || '';
          } else {
            const val = typeof part.value === 'string' ? part.value.trim() : '';
            if (part.fieldname === 'sessionId' && val) {
              sessionIdRaw = val;
            } else if (part.fieldname === 'durationMs' && val) {
              durationRaw = val;
            }
          }
        }

        if (sessionIdRaw !== undefined && !UUID_V4_REGEX.test(sessionIdRaw)) {
          throw new ApiError(
            400,
            'INVALID_SESSION_ID',
            'Identificador de sessao invalido.'
          );
        }

        validateOptionalDurationMs(durationRaw, config.maxDurationMs);

        if (!audioBuffer) {
          throw new ApiError(
            400,
            'INVALID_AUDIO',
            'Nenhum arquivo de audio foi enviado.'
          );
        }

        validateAudioBuffer({
          buffer: audioBuffer,
          filename,
          mimetype,
          maxAudioBytes: config.maxAudioBytes
        });

        const result = await conversationService.processTurn({
          sessionId: sessionIdRaw,
          audioBuffer,
          filename,
          mimetype
        });
        return result;
      } finally {
        audioBuffer?.fill(0);
      }
    });

    v1.delete('/sessions/:sessionId', async (request, reply) => {
      const { sessionId } = request.params as { sessionId: string };
      if (!UUID_V4_REGEX.test(sessionId)) {
        throw new ApiError(
          400,
          'INVALID_SESSION_ID',
          'Identificador de sessao invalido.'
        );
      }
      sessionStore.delete(sessionId);
      reply.code(204).send();
    });
  }, { prefix: '/api/v1' });

  return app;
}
