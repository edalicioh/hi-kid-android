export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface SttInput {
  audioBuffer: Buffer;
  filename: string;
  mimetype: string;
  signal: AbortSignal;
}

export interface SttResult {
  text: string;
}

export interface LlmInput {
  history: ChatMessage[];
  userText: string;
  signal: AbortSignal;
}

export interface LlmResult {
  replyText: string;
}

export interface TtsInput {
  text: string;
  signal: AbortSignal;
}

export interface TtsResult {
  audioBuffer: Buffer;
  mimeType: string;
}

export interface SttProvider {
  transcribe(input: SttInput): Promise<SttResult>;
}

export interface LlmProvider {
  generateReply(input: LlmInput): Promise<LlmResult>;
}

export interface TtsProvider {
  synthesize(input: TtsInput): Promise<TtsResult>;
}

export interface Providers {
  stt: SttProvider;
  llm: LlmProvider;
  tts: TtsProvider;
}
