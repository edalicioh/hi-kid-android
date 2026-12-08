import { ApiError } from '../errors.js';
import type { ChatMessage, LlmInput, LlmProvider, LlmResult } from './types.js';

export const DEFAULT_KID_SYSTEM_PROMPT =
  'You are a friendly English conversation partner for kids named Buddy. Your goal is to help a child practice spoken English. Rules: Always respond in simple, friendly English. Keep responses very short (1-2 sentences) for natural voice conversation. Be encouraging and gently correct grammar mistakes by modeling the right phrase naturally. Ask one simple follow-up question. Never use emojis, markdown, or special symbols. Keep all topics safe and appropriate for young children. Never ask for personal information such as full name, age, home address, phone number, or school; if the child offers personal info, gently remind them to keep it private and change to a fun safe topic.';

export interface OllamaClientConfig {
  baseUrl: string;
  model: string;
  keepAlive: string;
  systemPrompt?: string;
}

interface OllamaChatResponse {
  message?: {
    content?: string;
  };
}

function isAbortLikeError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  );
}

/** Cliente HTTP direto para geracao de respostas curtas no Ollama. */
export class OllamaClient implements LlmProvider {
  private readonly cfg: OllamaClientConfig;
  private readonly systemPrompt: string;

  constructor(cfg: OllamaClientConfig) {
    this.cfg = cfg;
    this.systemPrompt = cfg.systemPrompt?.trim() || DEFAULT_KID_SYSTEM_PROMPT;
  }

  async generateReply(input: LlmInput): Promise<LlmResult> {
    const messages: ChatMessage[] = [
      { role: 'system', content: this.systemPrompt },
      ...input.history,
      { role: 'user', content: input.userText }
    ];

    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.cfg.model,
          stream: false,
          keep_alive: this.cfg.keepAlive,
          messages,
          options: {
            temperature: 0.6,
            num_predict: 120
          }
        }),
        signal: input.signal
      });
    } catch (err) {
      if (input.signal.aborted || isAbortLikeError(err)) {
        throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido ao gerar a resposta.');
      }
      throw new ApiError(
        502,
        'LLM_UNAVAILABLE',
        'O modelo de conversa local esta indisponivel no momento.'
      );
    }

    if (!res.ok) {
      throw new ApiError(
        502,
        'LLM_UNAVAILABLE',
        'O modelo de conversa local falhou ao responder.'
      );
    }

    let data: OllamaChatResponse;
    try {
      const parsed = (await res.json()) as unknown;
      if (typeof parsed !== 'object' || parsed === null) {
        throw new ApiError(
          502,
          'LLM_UNAVAILABLE',
          'O modelo de conversa local retornou uma resposta invalida.'
        );
      }
      data = parsed as OllamaChatResponse;
    } catch (err) {
      if (err instanceof ApiError) {
        throw err;
      }
      if (input.signal.aborted || isAbortLikeError(err)) {
        throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido ao gerar a resposta.');
      }
      throw new ApiError(
        502,
        'LLM_UNAVAILABLE',
        'O modelo de conversa local retornou uma resposta invalida.'
      );
    }
    const replyText = typeof data.message?.content === 'string' ? data.message.content.trim() : '';
    if (!replyText) {
      throw new ApiError(
        502,
        'LLM_UNAVAILABLE',
        'O modelo de conversa retornou uma resposta vazia.'
      );
    }

    return { replyText };
  }
}
