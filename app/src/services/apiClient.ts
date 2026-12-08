import type {
  ApiErrorPayload,
  AuthCheckResponse,
  HealthResponse,
  ServerConfig,
  ServerLimits,
  TurnResponse,
} from '../types/api';

export const DEFAULT_SERVER_LIMITS: ServerLimits = {
  maxAudioBytes: 1_048_576,
  maxDurationMs: 10_000,
  turnTimeoutMs: 45_000,
};

const SHORT_REQUEST_TIMEOUT_MS = 10_000;

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export interface SendTurnInput {
  audioBlob: Blob;
  filename: string;
  sessionId?: string;
  durationMs?: number;
  timeoutMs?: number;
}

export interface ApiClientOptions {
  fetchImpl?: typeof fetch;
}

function trimTrailingSlashes(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function buildFallbackHttpMessage(status: number): string {
  if (status === 401) {
    return 'Token de acesso inválido ou ausente. Revise as configurações.';
  }
  if (status === 409) {
    return 'Já existe uma fala em processamento nesta conversa. Aguarde um instante.';
  }
  if (status === 413) {
    return 'O áudio gravado excedeu o limite máximo aceito pelo servidor.';
  }
  if (status === 429) {
    return 'Muitas tentativas em sequência. Aguarde alguns segundos e tente novamente.';
  }
  if (status === 502) {
    return 'Um serviço interno de voz ou IA está indisponível no momento.';
  }
  if (status === 504) {
    return 'O servidor demorou além do limite para responder. Tente novamente.';
  }
  return `Erro inesperado na comunicação com o servidor (HTTP ${status}).`;
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  try {
    const data = (await response.json()) as ApiErrorPayload;
    const code = data?.error?.code;
    const message = data?.error?.message;
    if (typeof code === 'string' && code.length > 0 && typeof message === 'string' && message.length > 0) {
      return new ApiClientError(response.status, code, message);
    }
  } catch {
    // Corpo não-JSON ou vazio: usa fallback seguro em pt-BR sem expor detalhes internos.
  }

  return new ApiClientError(
    response.status,
    `HTTP_${response.status}`,
    buildFallbackHttpMessage(response.status),
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<Response> {
  if (typeof fetchImpl !== 'function') {
    throw new ApiClientError(
      0,
      'NETWORK_UNSUPPORTED',
      'Cliente HTTP indisponível neste ambiente.',
    );
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new ApiClientError(0, 'ABORTED', 'Requisição cancelada.');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timerId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof ApiClientError) {
      throw error;
    }
    if (timedOut) {
      throw new ApiClientError(
        504,
        'TIMEOUT',
        'Tempo limite esgotado ao aguardar resposta do servidor.',
      );
    }
    if (externalSignal?.aborted) {
      throw new ApiClientError(0, 'ABORTED', 'Requisição cancelada.');
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Não foi possível conectar ao servidor local. Confira o endereço, a rede Wi-Fi e se a API está em execução.',
    );
  } finally {
    clearTimeout(timerId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function checkHealth(
  baseUrl: string,
  signal?: AbortSignal,
  options?: ApiClientOptions,
): Promise<HealthResponse> {
  const normalizedUrl = trimTrailingSlashes(baseUrl);
  const response = await fetchWithTimeout(
    `${normalizedUrl}/health`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
    },
    SHORT_REQUEST_TIMEOUT_MS,
    signal,
    options?.fetchImpl,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as HealthResponse;
}

export async function checkAuth(
  config: ServerConfig,
  signal?: AbortSignal,
  options?: ApiClientOptions,
): Promise<AuthCheckResponse> {
  const normalizedUrl = trimTrailingSlashes(config.baseUrl);
  const response = await fetchWithTimeout(
    `${normalizedUrl}/api/v1/auth/check`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${config.token}`,
      },
    },
    SHORT_REQUEST_TIMEOUT_MS,
    signal,
    options?.fetchImpl,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as AuthCheckResponse;
}

export async function sendTurn(
  config: ServerConfig,
  input: SendTurnInput,
  signal?: AbortSignal,
  options?: ApiClientOptions,
): Promise<TurnResponse> {
  const normalizedUrl = trimTrailingSlashes(config.baseUrl);
  const formData = new FormData();
  formData.append('audio', input.audioBlob, input.filename);
  if (input.sessionId) {
    formData.append('sessionId', input.sessionId);
  }
  if (typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)) {
    formData.append('durationMs', String(Math.round(input.durationMs)));
  }

  const timeoutMs = input.timeoutMs ?? DEFAULT_SERVER_LIMITS.turnTimeoutMs;
  const response = await fetchWithTimeout(
    `${normalizedUrl}/api/v1/turns`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${config.token}`,
      },
      body: formData,
    },
    timeoutMs,
    signal,
    options?.fetchImpl,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as TurnResponse;
}

export async function deleteSession(
  config: ServerConfig,
  sessionId: string,
  signal?: AbortSignal,
  options?: ApiClientOptions,
): Promise<void> {
  const normalizedUrl = trimTrailingSlashes(config.baseUrl);
  const response = await fetchWithTimeout(
    `${normalizedUrl}/api/v1/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${config.token}`,
      },
    },
    SHORT_REQUEST_TIMEOUT_MS,
    signal,
    options?.fetchImpl,
  );

  if (response.status === 204 || response.ok) {
    return;
  }

  throw await parseErrorResponse(response);
}
