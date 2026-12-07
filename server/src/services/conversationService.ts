import crypto from 'node:crypto';
import { ApiError } from '../errors.js';
import type { Providers } from '../providers/types.js';
import type { SessionConcurrencyGuard } from '../security/rateLimiter.js';
import type { SessionStore } from '../session/sessionStore.js';
import { sanitizeReplyForTts } from '../utils/textSanitizer.js';

export interface TurnRequest {
  sessionId?: string;
  audioBuffer: Buffer;
  filename: string;
  mimetype: string;
}

export interface TurnResponse {
  sessionId: string;
  transcript: string;
  replyText: string;
  audio: {
    mimeType: string;
    encoding: 'base64';
    data: string;
  };
  attribution: {
    tts: string;
  };
  timingsMs: {
    stt: number;
    llm: number;
    tts: number;
    total: number;
  };
}

/** Orquestra um turno de voz ponta a ponta garantindo limpeza de buffers em memoria. */
export class ConversationService {
  private readonly providers: Providers;
  private readonly sessionStore: SessionStore;
  private readonly concurrencyGuard: SessionConcurrencyGuard;
  private readonly turnTimeoutMs: number;

  constructor(params: {
    providers: Providers;
    sessionStore: SessionStore;
    concurrencyGuard: SessionConcurrencyGuard;
    turnTimeoutMs: number;
  }) {
    this.providers = params.providers;
    this.sessionStore = params.sessionStore;
    this.concurrencyGuard = params.concurrencyGuard;
    this.turnTimeoutMs = params.turnTimeoutMs;
  }

  async processTurn(req: TurnRequest): Promise<TurnResponse> {
    const sessionId = req.sessionId ?? crypto.randomUUID();
    this.concurrencyGuard.acquire(sessionId);

    const signal = AbortSignal.timeout(this.turnTimeoutMs);
    const totalStart = Date.now();
    let ttsBufferToWipe: Buffer | null = null;

    try {
      const sttStart = Date.now();
      const sttResult = await this.providers.stt.transcribe({
        audioBuffer: req.audioBuffer,
        filename: req.filename,
        mimetype: req.mimetype,
        signal
      });
      const sttMs = Date.now() - sttStart;

      const transcript = sttResult.text.trim();
      if (transcript.length < 2) {
        throw new ApiError(
          400,
          'EMPTY_TRANSCRIPT',
          'Nao foi possivel entender a fala. Tente falar mais perto do microfone.'
        );
      }

      const history = this.sessionStore.getMessages(sessionId);

      const llmStart = Date.now();
      const llmResult = await this.providers.llm.generateReply({
        history,
        userText: transcript,
        signal
      });
      const llmMs = Date.now() - llmStart;

      const replyText = sanitizeReplyForTts(llmResult.replyText);
      if (!replyText) {
        throw new ApiError(
          502,
          'LLM_UNAVAILABLE',
          'Nao foi possivel gerar uma resposta valida. Tente novamente.'
        );
      }

      const ttsStart = Date.now();
      const ttsResult = await this.providers.tts.synthesize({
        text: replyText,
        signal
      });
      const ttsMs = Date.now() - ttsStart;

      ttsBufferToWipe = ttsResult.audioBuffer;
      const audioBase64 = ttsResult.audioBuffer.toString('base64');

      this.sessionStore.appendTurn(sessionId, transcript, replyText);

      return {
        sessionId,
        transcript,
        replyText,
        audio: {
          mimeType: ttsResult.mimeType,
          encoding: 'base64',
          data: audioBase64
        },
        attribution: {
          tts: 'Kyutai pocket-tts (CC-BY-4.0)'
        },
        timingsMs: {
          stt: sttMs,
          llm: llmMs,
          tts: ttsMs,
          total: Date.now() - totalStart
        }
      };
    } finally {
      req.audioBuffer.fill(0);
      ttsBufferToWipe?.fill(0);
      this.concurrencyGuard.release(sessionId);
    }
  }
}
