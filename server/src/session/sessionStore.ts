import type { ChatMessage } from '../providers/types.js';

interface SessionEntry {
  messages: ChatMessage[];
  updatedAt: number;
}

export interface SessionStoreOptions {
  ttlMs: number;
  maxTurns: number;
  maxSessions: number;
}

/** Armazena historico limitado de conversa apenas em RAM com TTL e descarte LRU. */
export class SessionStore {
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly ttlMs: number;
  private readonly maxMessages: number;
  private readonly maxSessions: number;

  constructor(options: SessionStoreOptions) {
    this.ttlMs = options.ttlMs;
    this.maxMessages = Math.max(2, options.maxTurns * 2);
    this.maxSessions = Math.max(1, options.maxSessions);
  }

  private purgeExpired(now: number): void {
    for (const [id, entry] of this.sessions.entries()) {
      if (now - entry.updatedAt > this.ttlMs) {
        this.sessions.delete(id);
      }
    }
  }

  getMessages(sessionId: string, now: number = Date.now()): ChatMessage[] {
    this.purgeExpired(now);
    const entry = this.sessions.get(sessionId);
    if (!entry) return [];

    // Atualiza ordem LRU
    entry.updatedAt = now;
    this.sessions.delete(sessionId);
    this.sessions.set(sessionId, entry);
    return entry.messages.map((m) => ({ ...m }));
  }

  appendTurn(
    sessionId: string,
    userText: string,
    assistantText: string,
    now: number = Date.now()
  ): void {
    this.purgeExpired(now);
    const existing = this.sessions.get(sessionId);
    const nextMessages = existing ? [...existing.messages] : [];
    nextMessages.push(
      { role: 'user', content: userText },
      { role: 'assistant', content: assistantText }
    );

    const trimmed =
      nextMessages.length > this.maxMessages
        ? nextMessages.slice(nextMessages.length - this.maxMessages)
        : nextMessages;

    if (existing) {
      this.sessions.delete(sessionId);
    }
    this.sessions.set(sessionId, { messages: trimmed, updatedAt: now });

    while (this.sessions.size > this.maxSessions) {
      const oldestKey = this.sessions.keys().next().value;
      if (!oldestKey) break;
      this.sessions.delete(oldestKey);
    }
  }

  delete(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  size(now: number = Date.now()): number {
    this.purgeExpired(now);
    return this.sessions.size;
  }
}
