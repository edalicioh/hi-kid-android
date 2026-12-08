import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MAX_RECORDING_DURATION_MS,
  MICROPHONE_DENIED_INSTRUCTIONS,
  MicrophoneAccessError,
  PushToTalkRecorder,
  queryMicrophonePermission,
  RECORDING_TOO_SHORT_MESSAGE,
  type RecordingOutcome,
} from '../services/audioRecorder';

function createFakeStream() {
  const stop = vi.fn();
  const track = { stop } as unknown as MediaStreamTrack;
  const stream = {
    getTracks: () => [track],
  } as unknown as MediaStream;
  return { stream, stop };
}

function createFakeMediaRecorderClass(supportedMimeTypes: string[] = ['audio/webm;codecs=opus']) {
  const instances: FakeMediaRecorder[] = [];

  class FakeMediaRecorder {
    static isTypeSupported = vi.fn((mimeType: string) =>
      supportedMimeTypes.includes(mimeType),
    );

    readonly mimeType: string;
    state: RecordingState = 'inactive';
    ondataavailable: ((event: BlobEvent) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;

    constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
      this.mimeType = options?.mimeType ?? 'audio/webm';
      instances.push(this);
    }

    start = vi.fn(() => {
      this.state = 'recording';
    });

    stop = vi.fn(() => {
      this.state = 'inactive';
      this.ondataavailable?.({
        data: new Blob(['fake-audio-payload'], { type: this.mimeType }),
      } as BlobEvent);
      this.onstop?.();
    });
  }

  return {
    MediaRecorderClass: FakeMediaRecorder as unknown as typeof MediaRecorder,
    instances,
  };
}

describe('audioRecorder', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('classifica permissão negada com instruções claras em pt-BR', async () => {
    const { MediaRecorderClass } = createFakeMediaRecorderClass();
    const getUserMedia = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Denied'), { name: 'NotAllowedError' }));

    const permState = await queryMicrophonePermission({
      mediaDevices: { getUserMedia },
      permissions: {
        query: vi.fn().mockResolvedValue({ state: 'denied' } as PermissionStatus),
      },
      MediaRecorderClass,
    });
    expect(permState).toBe('denied');

    const recorder = new PushToTalkRecorder({
      mediaDevices: { getUserMedia },
      MediaRecorderClass,
    });

    await expect(recorder.start()).rejects.toEqual(
      new MicrophoneAccessError('PERMISSION_DENIED', MICROPHONE_DENIED_INSTRUCTIONS),
    );
  });

  it('retorna prompt em plataforma Capacitor nativa mesmo quando permissions.query reporta denied no WebView', async () => {
    const { MediaRecorderClass } = createFakeMediaRecorderClass();
    const query = vi.fn().mockResolvedValue({ state: 'denied' } as PermissionStatus);

    const permState = await queryMicrophonePermission({
      mediaDevices: { getUserMedia: vi.fn() },
      permissions: { query },
      MediaRecorderClass,
      isNativePlatform: true,
    });

    expect(permState).toBe('prompt');
    expect(query).not.toHaveBeenCalled();
  });

  it('descarta toque curto (< 300 ms), libera microfone e não retorna áudio', async () => {
    let currentTime = 1000;
    const { stream, stop: stopTrack } = createFakeStream();
    const { MediaRecorderClass } = createFakeMediaRecorderClass();

    const recorder = new PushToTalkRecorder({
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      MediaRecorderClass,
      now: () => currentTime,
    });

    await recorder.start();
    currentTime = 1180; // 180 ms
    const outcome = await recorder.stop();

    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(outcome).toEqual({
      status: 'too_short',
      durationMs: 180,
      message: RECORDING_TOO_SHORT_MESSAGE,
    });
  });

  it('grava áudio válido (>= 300 ms) selecionando formato compatível e liberando track', async () => {
    let currentTime = 2000;
    const { stream, stop: stopTrack } = createFakeStream();
    const { MediaRecorderClass } = createFakeMediaRecorderClass(['audio/mp4']);

    const recorder = new PushToTalkRecorder({
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      MediaRecorderClass,
      now: () => currentTime,
    });

    await recorder.start();
    currentTime = 3600; // 1600 ms
    const outcome = await recorder.stop();

    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(outcome.status).toBe('recorded');
    if (outcome.status === 'recorded') {
      expect(outcome.filename).toBe('recording.m4a');
      expect(outcome.mimeType).toBe('audio/mp4');
      expect(outcome.durationMs).toBe(1600);
      expect(outcome.reachedMaxDuration).toBe(false);
      expect(outcome.audioBlob.size).toBeGreaterThan(0);
    }
  });

  it('encerra automaticamente ao atingir o limite máximo de 10 s', async () => {
    vi.useFakeTimers();
    const { stream, stop: stopTrack } = createFakeStream();
    const { MediaRecorderClass } = createFakeMediaRecorderClass();
    const onAutoStop = vi.fn<(outcome: RecordingOutcome) => void>();

    const recorder = new PushToTalkRecorder({
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      MediaRecorderClass,
      now: () => Date.now(),
    });

    await recorder.start({
      maxDurationMs: DEFAULT_MAX_RECORDING_DURATION_MS,
      onAutoStop,
    });

    await vi.advanceTimersByTimeAsync(DEFAULT_MAX_RECORDING_DURATION_MS);

    expect(stopTrack).toHaveBeenCalled();
    expect(onAutoStop).toHaveBeenCalledTimes(1);
    const outcome = onAutoStop.mock.calls[0]?.[0];
    expect(outcome?.status).toBe('recorded');
    if (outcome?.status === 'recorded') {
      expect(outcome.reachedMaxDuration).toBe(true);
      expect(outcome.durationMs).toBe(10_000);
    }
  });

  it('cancelamento libera track.stop() imediatamente e descarta chunks sem enviar', async () => {
    vi.useFakeTimers();
    const { stream, stop: stopTrack } = createFakeStream();
    const { MediaRecorderClass } = createFakeMediaRecorderClass();
    const onAutoStop = vi.fn();

    const recorder = new PushToTalkRecorder({
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) },
      MediaRecorderClass,
      now: () => Date.now(),
    });

    await recorder.start({ onAutoStop });
    await vi.advanceTimersByTimeAsync(1200);
    recorder.cancel();

    const outcomeAfterCancel = await recorder.stop();
    expect(stopTrack).toHaveBeenCalled();
    expect(outcomeAfterCancel).toEqual({ status: 'cancelled' });
    expect(onAutoStop).not.toHaveBeenCalled();

    // Mesmo avançando o tempo até 10 s, o callback de auto-stop não deve disparar.
    await vi.advanceTimersByTimeAsync(DEFAULT_MAX_RECORDING_DURATION_MS);
    expect(onAutoStop).not.toHaveBeenCalled();
  });
});
