export const DEFAULT_CORS_ORIGINS =
  'http://localhost,capacitor://localhost,https://localhost,http://localhost:5173,http://127.0.0.1:5173';

export interface AppConfig {
  port: number;
  host: string;
  apiToken: string;
  corsOrigins: string[];
  m52BaseUrl: string;
  m52ApiKey: string;
  m52SttModel: string;
  m52TtsModel: string;
  m52TtsVoice: string;
  m52PollIntervalMs: number;
  ollamaBaseUrl: string;
  ollamaModel: string;
  ollamaKeepAlive: string;
  maxAudioBytes: number;
  maxDurationMs: number;
  turnTimeoutMs: number;
  sessionTtlMs: number;
  sessionMaxTurns: number;
  sessionMaxCount: number;
  rateLimitPerMin: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Variavel de ambiente ${name} deve ser um inteiro positivo.`);
  }
  return parsed;
}

function parseHttpUrl(raw: string | undefined, fallback: string | undefined, name: string): string {
  const value = (raw ?? fallback ?? '').trim();
  if (!value) {
    throw new Error(`Variavel de ambiente obrigatoria ausente: ${name}.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Variavel de ambiente ${name} nao e uma URL valida.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Variavel de ambiente ${name} deve usar protocolo http ou https.`);
  }
  return value.replace(/\/+$/, '');
}

function parseRequiredSecret(raw: string | undefined, minLength: number, name: string): string {
  const value = (raw ?? '').trim();
  if (value.length < minLength) {
    throw new Error(
      `Variavel de ambiente ${name} deve ser definida com pelo menos ${minLength} caracteres.`
    );
  }
  return value;
}

/** Carrega e valida a configuracao da API a partir das variaveis de ambiente. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const corsRaw = env.HIKID_CORS_ORIGINS ?? DEFAULT_CORS_ORIGINS;
  const corsOrigins = corsRaw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    port: parsePositiveInt(env.HIKID_PORT, 8080, 'HIKID_PORT'),
    host: (env.HIKID_HOST ?? '0.0.0.0').trim() || '0.0.0.0',
    apiToken: parseRequiredSecret(env.HIKID_API_TOKEN, 16, 'HIKID_API_TOKEN'),
    corsOrigins,
    m52BaseUrl: parseHttpUrl(env.M52_BASE_URL, undefined, 'M52_BASE_URL'),
    m52ApiKey: parseRequiredSecret(env.M52_API_KEY, 8, 'M52_API_KEY'),
    m52SttModel: (env.M52_STT_MODEL ?? 'tiny-q5_1').trim() || 'tiny-q5_1',
    m52TtsModel: (env.M52_TTS_MODEL ?? 'pocket-tts').trim() || 'pocket-tts',
    m52TtsVoice: (env.M52_TTS_VOICE ?? 'alba').trim() || 'alba',
    m52PollIntervalMs: parsePositiveInt(env.M52_POLL_INTERVAL_MS, 250, 'M52_POLL_INTERVAL_MS'),
    ollamaBaseUrl: parseHttpUrl(env.OLLAMA_BASE_URL, 'http://ollama:11434', 'OLLAMA_BASE_URL'),
    ollamaModel: (env.OLLAMA_MODEL ?? 'qwen2.5:1.5b').trim() || 'qwen2.5:1.5b',
    ollamaKeepAlive: (env.OLLAMA_KEEP_ALIVE ?? '10m').trim() || '10m',
    maxAudioBytes: parsePositiveInt(env.MAX_AUDIO_BYTES, 1_048_576, 'MAX_AUDIO_BYTES'),
    maxDurationMs: parsePositiveInt(env.MAX_DURATION_MS, 10_000, 'MAX_DURATION_MS'),
    turnTimeoutMs: parsePositiveInt(env.TURN_TIMEOUT_MS, 45_000, 'TURN_TIMEOUT_MS'),
    sessionTtlMs: parsePositiveInt(env.SESSION_TTL_MS, 1_800_000, 'SESSION_TTL_MS'),
    sessionMaxTurns: parsePositiveInt(env.SESSION_MAX_TURNS, 6, 'SESSION_MAX_TURNS'),
    sessionMaxCount: parsePositiveInt(env.SESSION_MAX_COUNT, 20, 'SESSION_MAX_COUNT'),
    rateLimitPerMin: parsePositiveInt(env.RATE_LIMIT_PER_MIN, 15, 'RATE_LIMIT_PER_MIN')
  };
}
