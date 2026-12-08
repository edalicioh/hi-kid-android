export interface ServerConfig {
  baseUrl: string;
  token: string;
}

export interface ServerLimits {
  maxAudioBytes: number;
  maxDurationMs: number;
  turnTimeoutMs: number;
}

export interface HealthResponse {
  status: string;
  service: string;
}

export interface AuthCheckResponse {
  status: string;
  authenticated: boolean;
  limits: ServerLimits;
}

export interface TurnAudioPayload {
  mimeType: string;
  encoding: string;
  data: string;
}

export interface TurnAttribution {
  tts: string;
}

export interface TurnTimingsMs {
  stt: number;
  llm: number;
  tts: number;
  total: number;
}

export interface TurnResponse {
  sessionId: string;
  transcript: string;
  replyText: string;
  audio: TurnAudioPayload;
  attribution: TurnAttribution;
  timingsMs: TurnTimingsMs;
}

export interface ApiErrorPayload {
  error?: {
    code?: string;
    message?: string;
  };
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
}

export type ConversationState =
  | 'unconfigured'
  | 'idle'
  | 'recording'
  | 'processing'
  | 'speaking'
  | 'error';
