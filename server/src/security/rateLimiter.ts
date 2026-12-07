import { ApiError } from '../errors.js';

/** Limitador simples por janela deslizante de 60 segundos em memoria. */
export class SlidingWindowRateLimiter {
  private readonly maxPerMinute: number;
  private readonly hits = new Map<string, number[]>();

  constructor(maxPerMinute: number) {
    this.maxPerMinute = maxPerMinute;
  }

  check(key: string, now: number = Date.now()): void {
    const cutoff = now - 60_000;
    const list = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (list.length >= this.maxPerMinute) {
      this.hits.set(key, list);
      throw new ApiError(
        429,
        'RATE_LIMITED',
        'Muitas requisicoes em pouco tempo. Aguarde alguns segundos e tente novamente.'
      );
    }

    list.push(now);
    this.hits.set(key, list);
  }
}

/** Impede turnos simultaneos concorrentes para o mesmo sessionId. */
export class SessionConcurrencyGuard {
  private readonly active = new Set<string>();

  acquire(sessionId: string): void {
    if (this.active.has(sessionId)) {
      throw new ApiError(
        409,
        'SESSION_BUSY',
        'Ja existe uma conversa em processamento para esta sessao. Aguarde finalizar.'
      );
    }
    this.active.add(sessionId);
  }

  release(sessionId: string): void {
    this.active.delete(sessionId);
  }
}
