import { Capacitor } from '@capacitor/core';

export type MicrophonePermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface SupportedAudioFormat {
  mimeType: string;
  extension: 'm4a' | 'webm' | 'ogg';
}

export const MIN_RECORDING_DURATION_MS = 300;
export const DEFAULT_MAX_RECORDING_DURATION_MS = 10_000;

export const MICROPHONE_DENIED_INSTRUCTIONS =
  'Permissão de microfone negada. Para gravar sua voz, libere o acesso ao microfone nas configurações do navegador ou do aplicativo Android (Permissões > Microfone) e tente novamente.';

export const MICROPHONE_UNSUPPORTED_MESSAGE =
  'Captura de áudio não suportada neste dispositivo ou navegador.';

export const RECORDING_TOO_SHORT_MESSAGE = 'Segure o botão um pouco mais para gravar.';

const AUDIO_FORMAT_CANDIDATES: SupportedAudioFormat[] = [
  { mimeType: 'audio/mp4', extension: 'm4a' },
  { mimeType: 'audio/webm;codecs=opus', extension: 'webm' },
  { mimeType: 'audio/webm', extension: 'webm' },
  { mimeType: 'audio/ogg;codecs=opus', extension: 'ogg' },
];

export type RecordingOutcome =
  | {
      status: 'recorded';
      audioBlob: Blob;
      filename: string;
      mimeType: string;
      durationMs: number;
      reachedMaxDuration: boolean;
    }
  | {
      status: 'too_short';
      durationMs: number;
      message: string;
    }
  | {
      status: 'cancelled';
    }
  | {
      status: 'error';
      code: 'PERMISSION_DENIED' | 'UNSUPPORTED' | 'EMPTY_AUDIO' | 'RECORDER_ERROR';
      message: string;
    };

export interface AudioRecorderEnvironment {
  mediaDevices?: Pick<MediaDevices, 'getUserMedia'>;
  permissions?: Pick<Permissions, 'query'>;
  MediaRecorderClass?: typeof MediaRecorder;
  isNativePlatform?: boolean;
  now?: () => number;
}

export interface StartRecordingOptions {
  maxDurationMs?: number;
  onAutoStop?: (outcome: RecordingOutcome) => void;
}

export class MicrophoneAccessError extends Error {
  readonly code: 'PERMISSION_DENIED' | 'UNSUPPORTED' | 'RECORDER_ERROR';

  constructor(
    code: 'PERMISSION_DENIED' | 'UNSUPPORTED' | 'RECORDER_ERROR',
    message: string,
  ) {
    super(message);
    this.name = 'MicrophoneAccessError';
    this.code = code;
  }
}

function resolveEnv(env?: AudioRecorderEnvironment) {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  return {
    mediaDevices: env?.mediaDevices ?? nav?.mediaDevices,
    permissions: env?.permissions ?? nav?.permissions,
    MediaRecorderClass:
      env?.MediaRecorderClass ??
      (typeof globalThis.MediaRecorder !== 'undefined'
        ? globalThis.MediaRecorder
        : undefined),
    isNativePlatform: env?.isNativePlatform ?? Capacitor.isNativePlatform(),
    now: env?.now ?? (() => Date.now()),
  };
}

export function stopStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignora erro ao encerrar track já finalizada.
    }
  }
}

export async function queryMicrophonePermission(
  env?: AudioRecorderEnvironment,
): Promise<MicrophonePermissionState> {
  const { mediaDevices, permissions, MediaRecorderClass, isNativePlatform } = resolveEnv(env);
  if (!mediaDevices?.getUserMedia || !MediaRecorderClass) {
    return 'unsupported';
  }

  // No WebView Android (Capacitor), permissions.query({ name: 'microphone' }) costuma
  // retornar 'denied' antes da primeira chamada a getUserMedia mesmo com RECORD_AUDIO ativo.
  if (isNativePlatform) {
    return 'prompt';
  }

  if (!permissions?.query) {
    return 'prompt';
  }

  try {
    const status = await permissions.query({ name: 'microphone' as PermissionName });
    if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
      return status.state;
    }
  } catch {
    // Alguns WebViews lançam TypeError para 'microphone' em permissions.query.
  }

  return 'prompt';
}

export function selectSupportedAudioFormat(
  MediaRecorderClass?: typeof MediaRecorder,
): SupportedAudioFormat | null {
  const ctor =
    MediaRecorderClass ??
    (typeof globalThis.MediaRecorder !== 'undefined' ? globalThis.MediaRecorder : undefined);

  if (!ctor) {
    return null;
  }

  if (typeof ctor.isTypeSupported !== 'function') {
    return AUDIO_FORMAT_CANDIDATES[2];
  }

  for (const candidate of AUDIO_FORMAT_CANDIDATES) {
    if (ctor.isTypeSupported(candidate.mimeType)) {
      return candidate;
    }
  }

  return null;
}

function classifyGetUserMediaError(error: unknown): MicrophoneAccessError {
  const errName =
    typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { name?: unknown }).name)
      : '';

  if (
    errName === 'NotAllowedError' ||
    errName === 'PermissionDeniedError' ||
    errName === 'SecurityError'
  ) {
    return new MicrophoneAccessError('PERMISSION_DENIED', MICROPHONE_DENIED_INSTRUCTIONS);
  }

  if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
    return new MicrophoneAccessError(
      'UNSUPPORTED',
      'Nenhum microfone disponível foi encontrado neste dispositivo.',
    );
  }

  if (errName === 'NotReadableError' || errName === 'TrackStartError') {
    return new MicrophoneAccessError(
      'RECORDER_ERROR',
      'O microfone está ocupado por outro aplicativo. Feche o outro uso e tente novamente.',
    );
  }

  return new MicrophoneAccessError(
    'RECORDER_ERROR',
    'Não foi possível acessar o microfone. Tente novamente.',
  );
}

export class PushToTalkRecorder {
  private readonly env: AudioRecorderEnvironment;
  private activeStream: MediaStream | null = null;
  private activeRecorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private maxDurationMs = DEFAULT_MAX_RECORDING_DURATION_MS;
  private maxTimerId: ReturnType<typeof setTimeout> | null = null;
  private cancelled = false;
  private autoStopped = false;
  private isStarting = false;
  private selectedFormat: SupportedAudioFormat | null = null;
  private stopResolver: ((outcome: RecordingOutcome) => void) | null = null;
  private pendingOnAutoStop: ((outcome: RecordingOutcome) => void) | undefined;

  constructor(env: AudioRecorderEnvironment = {}) {
    this.env = env;
  }

  async start(options: StartRecordingOptions = {}): Promise<void> {
    if (this.isStarting || this.activeRecorder) {
      return;
    }

    const { mediaDevices, MediaRecorderClass, now } = resolveEnv(this.env);
    if (!mediaDevices?.getUserMedia || !MediaRecorderClass) {
      throw new MicrophoneAccessError('UNSUPPORTED', MICROPHONE_UNSUPPORTED_MESSAGE);
    }

    const format = selectSupportedAudioFormat(MediaRecorderClass);
    if (!format) {
      throw new MicrophoneAccessError(
        'UNSUPPORTED',
        'Nenhum formato de gravação compatível (M4A, WebM ou OGG) é suportado neste dispositivo.',
      );
    }

    this.cancelled = false;
    this.autoStopped = false;
    this.chunks = [];
    this.isStarting = true;
    this.selectedFormat = format;
    this.maxDurationMs = options.maxDurationMs ?? DEFAULT_MAX_RECORDING_DURATION_MS;
    this.pendingOnAutoStop = options.onAutoStop;

    let stream: MediaStream;
    try {
      stream = await mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      this.isStarting = false;
      throw classifyGetUserMediaError(error);
    }

    if (this.cancelled) {
      this.isStarting = false;
      stopStreamTracks(stream);
      return;
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorderClass(stream, { mimeType: format.mimeType });
    } catch {
      stopStreamTracks(stream);
      this.isStarting = false;
      throw new MicrophoneAccessError(
        'RECORDER_ERROR',
        'Não foi possível iniciar o gravador de áudio.',
      );
    }

    this.activeStream = stream;
    this.activeRecorder = recorder;
    this.isStarting = false;
    this.startedAt = now();

    recorder.ondataavailable = (event: BlobEvent) => {
      if (!this.cancelled && event.data && event.data.size > 0) {
        this.chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      this.clearMaxTimer();
      this.releaseActiveStream();
      const resolver = this.stopResolver;
      this.resetSessionState();
      const outcome: RecordingOutcome = {
        status: 'error',
        code: 'RECORDER_ERROR',
        message: 'Ocorreu uma falha durante a gravação do microfone. Tente novamente.',
      };
      if (resolver) {
        resolver(outcome);
      } else if (this.pendingOnAutoStop) {
        this.pendingOnAutoStop(outcome);
      }
    };

    recorder.onstop = () => {
      const outcome = this.finalizeRecordingOutcome();
      const resolver = this.stopResolver;
      const autoStopCallback = this.pendingOnAutoStop;
      const wasAutoStopped = this.autoStopped;
      this.resetSessionState();

      if (resolver) {
        resolver(outcome);
      } else if (wasAutoStopped && autoStopCallback && outcome.status !== 'cancelled') {
        autoStopCallback(outcome);
      }
    };

    recorder.start();

    this.maxTimerId = setTimeout(() => {
      this.handleMaxDurationReached();
    }, this.maxDurationMs);
  }

  async stop(): Promise<RecordingOutcome> {
    this.clearMaxTimer();

    if (this.cancelled) {
      this.cleanupCancelled();
      return { status: 'cancelled' };
    }

    const recorder = this.activeRecorder;
    if (!recorder) {
      return { status: 'cancelled' };
    }

    if (recorder.state === 'inactive') {
      const outcome = this.finalizeRecordingOutcome();
      this.resetSessionState();
      return outcome;
    }

    return new Promise<RecordingOutcome>((resolve) => {
      this.stopResolver = resolve;
      try {
        recorder.stop();
      } catch {
        this.releaseActiveStream();
        this.resetSessionState();
        resolve({
          status: 'error',
          code: 'RECORDER_ERROR',
          message: 'Não foi possível finalizar a gravação de áudio.',
        });
      }
    });
  }

  cancel(): void {
    this.cancelled = true;
    this.clearMaxTimer();

    const recorder = this.activeRecorder;
    const resolver = this.stopResolver;
    this.chunks = [];
    this.releaseActiveStream();

    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Segue limpeza mesmo se o gravador já tiver falhado.
      }
    }

    if (resolver) {
      this.stopResolver = null;
      resolver({ status: 'cancelled' });
    }

    if (!recorder || recorder.state === 'inactive') {
      this.resetSessionState();
    }
  }

  isRecording(): boolean {
    return this.isStarting || this.activeRecorder !== null;
  }

  private handleMaxDurationReached(): void {
    this.clearMaxTimer();
    if (this.cancelled || !this.activeRecorder) {
      return;
    }

    this.autoStopped = true;
    if (this.activeRecorder.state !== 'inactive') {
      try {
        this.activeRecorder.stop();
      } catch {
        this.releaseActiveStream();
        const autoStop = this.pendingOnAutoStop;
        this.resetSessionState();
        autoStop?.({
          status: 'error',
          code: 'RECORDER_ERROR',
          message: 'Não foi possível encerrar a gravação ao atingir o limite de tempo.',
        });
      }
    }
  }

  private finalizeRecordingOutcome(): RecordingOutcome {
    const { now } = resolveEnv(this.env);
    this.releaseActiveStream();

    if (this.cancelled) {
      this.chunks = [];
      return { status: 'cancelled' };
    }

    const rawDuration = Math.max(0, now() - this.startedAt);
    const durationMs = this.autoStopped
      ? Math.min(this.maxDurationMs, Math.max(rawDuration, MIN_RECORDING_DURATION_MS))
      : rawDuration;

    if (!this.autoStopped && durationMs < MIN_RECORDING_DURATION_MS) {
      this.chunks = [];
      return {
        status: 'too_short',
        durationMs,
        message: RECORDING_TOO_SHORT_MESSAGE,
      };
    }

    const format = this.selectedFormat ?? { mimeType: 'audio/webm', extension: 'webm' as const };
    const effectiveMime =
      this.activeRecorder?.mimeType && this.activeRecorder.mimeType.length > 0
        ? this.activeRecorder.mimeType
        : format.mimeType;

    const audioBlob = new Blob(this.chunks, { type: effectiveMime });
    this.chunks = [];

    if (audioBlob.size === 0) {
      return {
        status: 'error',
        code: 'EMPTY_AUDIO',
        message: 'Nenhum som foi capturado. Segure o botão e fale próximo ao microfone.',
      };
    }

    return {
      status: 'recorded',
      audioBlob,
      filename: `recording.${format.extension}`,
      mimeType: effectiveMime,
      durationMs,
      reachedMaxDuration: this.autoStopped,
    };
  }

  private cleanupCancelled(): void {
    this.chunks = [];
    this.releaseActiveStream();
    this.resetSessionState();
  }

  private clearMaxTimer(): void {
    if (this.maxTimerId !== null) {
      clearTimeout(this.maxTimerId);
      this.maxTimerId = null;
    }
  }

  private releaseActiveStream(): void {
    const stream = this.activeStream;
    this.activeStream = null;
    stopStreamTracks(stream);
  }

  private resetSessionState(): void {
    this.clearMaxTimer();
    this.releaseActiveStream();
    this.activeRecorder = null;
    this.selectedFormat = null;
    this.stopResolver = null;
    this.pendingOnAutoStop = undefined;
    this.isStarting = false;
  }
}
