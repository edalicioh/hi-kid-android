import type { TurnAudioPayload } from '../types/api';

export interface PlayableAudioElement {
  src: string;
  onended: ((event: Event) => void) | null;
  onerror: ((event: Event | string) => void) | null;
  play(): Promise<void> | void;
  pause(): void;
}

export interface AudioPlayerCallbacks {
  onEnded?: () => void;
  onError?: (message: string) => void;
}

export interface AudioPlayerEnvironment {
  createAudio?: () => PlayableAudioElement;
}

export const AUDIO_DECODE_ERROR_MESSAGE =
  'Não foi possível processar o áudio recebido do servidor.';

export const AUDIO_PLAYBACK_ERROR_MESSAGE =
  'Não foi possível reproduzir o áudio da resposta. Use "Ouvir novamente" ou continue falando.';

export function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (!clean) {
    throw new Error('Conteúdo de áudio Base64 vazio.');
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class ResponseAudioPlayer {
  private readonly createAudio: () => PlayableAudioElement;
  private activeAudio: PlayableAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private lastPayload: TurnAudioPayload | null = null;

  constructor(env: AudioPlayerEnvironment = {}) {
    this.createAudio =
      env.createAudio ??
      (() => {
        if (typeof Audio === 'undefined') {
          throw new Error('Reprodutor de áudio indisponível neste ambiente.');
        }
        return new Audio();
      });
  }

  hasLastAudio(): boolean {
    return this.lastPayload !== null;
  }

  async play(
    payload: TurnAudioPayload,
    callbacks: AudioPlayerCallbacks = {},
  ): Promise<void> {
    this.stop();
    this.lastPayload = payload;

    let bytes: Uint8Array;
    try {
      bytes = decodeBase64ToBytes(payload.data);
    } catch {
      throw new Error(AUDIO_DECODE_ERROR_MESSAGE);
    }

    const mimeType = payload.mimeType || 'audio/wav';
    const blobBytes = new Uint8Array(bytes.byteLength);
    blobBytes.set(bytes);
    const blob = new Blob([blobBytes], { type: mimeType });
    const objectUrl = URL.createObjectURL(blob);

    let audio: PlayableAudioElement;
    try {
      audio = this.createAudio();
    } catch {
      URL.revokeObjectURL(objectUrl);
      throw new Error(AUDIO_PLAYBACK_ERROR_MESSAGE);
    }

    this.activeAudio = audio;
    this.activeObjectUrl = objectUrl;

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) {
        return;
      }
      cleanedUp = true;
      audio.onended = null;
      audio.onerror = null;
      if (this.activeAudio === audio) {
        this.activeAudio = null;
      }
      if (this.activeObjectUrl === objectUrl) {
        this.activeObjectUrl = null;
      }
      URL.revokeObjectURL(objectUrl);
    };

    audio.onended = () => {
      cleanup();
      callbacks.onEnded?.();
    };

    audio.onerror = () => {
      cleanup();
      callbacks.onError?.(AUDIO_PLAYBACK_ERROR_MESSAGE);
    };

    audio.src = objectUrl;

    try {
      await audio.play();
    } catch {
      cleanup();
      throw new Error(AUDIO_PLAYBACK_ERROR_MESSAGE);
    }
  }

  async replayLast(callbacks: AudioPlayerCallbacks = {}): Promise<boolean> {
    if (!this.lastPayload) {
      return false;
    }
    await this.play(this.lastPayload, callbacks);
    return true;
  }

  stop(): void {
    const audio = this.activeAudio;
    const objectUrl = this.activeObjectUrl;
    this.activeAudio = null;
    this.activeObjectUrl = null;

    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
      } catch {
        // Ignora falha ao pausar elemento já encerrado.
      }
    }

    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }

  clear(): void {
    this.stop();
    this.lastPayload = null;
  }
}
