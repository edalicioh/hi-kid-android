export type ApiErrorCode =
  | 'INVALID_AUDIO'
  | 'AUDIO_TOO_LONG'
  | 'INVALID_SESSION_ID'
  | 'EMPTY_TRANSCRIPT'
  | 'UNAUTHORIZED'
  | 'SESSION_BUSY'
  | 'AUDIO_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'STT_UNAVAILABLE'
  | 'LLM_UNAVAILABLE'
  | 'TTS_UNAVAILABLE'
  | 'UPSTREAM_TIMEOUT'
  | 'INTERNAL_ERROR';

/** Erro padronizado de resposta HTTP em portugues sem vazar detalhes internos. */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;

  constructor(statusCode: number, code: ApiErrorCode, message: string) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
