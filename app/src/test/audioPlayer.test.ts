import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIO_PLAYBACK_ERROR_MESSAGE,
  ResponseAudioPlayer,
  type PlayableAudioElement,
} from '../services/audioPlayer';

describe('audioPlayer', () => {
  beforeEach(() => {
    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        configurable: true,
        value: vi.fn(),
      });
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        configurable: true,
        value: vi.fn(),
      });
    }
  });

  it('decodifica Base64 WAV, reproduz áudio e revoga ObjectURL ao finalizar', async () => {
    const createObjectURL = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:hikid-audio-1');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const fakeAudio: PlayableAudioElement = {
      src: '',
      onended: null,
      onerror: null,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };

    const player = new ResponseAudioPlayer({
      createAudio: () => fakeAudio,
    });

    const onEnded = vi.fn();
    await player.play(
      {
        mimeType: 'audio/wav',
        encoding: 'base64',
        data: 'UklGRg==',
      },
      { onEnded },
    );

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const createdBlob = createObjectURL.mock.calls[0]?.[0] as Blob;
    expect(createdBlob.type).toBe('audio/wav');
    expect(fakeAudio.src).toBe('blob:hikid-audio-1');
    expect(fakeAudio.play).toHaveBeenCalledTimes(1);
    expect(player.hasLastAudio()).toBe(true);

    fakeAudio.onended?.(new Event('ended'));

    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:hikid-audio-1');
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it('revoga ObjectURL quando ocorre erro durante a reprodução (onerror)', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:hikid-audio-err');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const fakeAudio: PlayableAudioElement = {
      src: '',
      onended: null,
      onerror: null,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    };

    const player = new ResponseAudioPlayer({
      createAudio: () => fakeAudio,
    });

    const onError = vi.fn();
    await player.play(
      {
        mimeType: 'audio/wav',
        encoding: 'base64',
        data: 'UklGRg==',
      },
      { onError },
    );

    fakeAudio.onerror?.(new Event('error'));

    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:hikid-audio-err');
    expect(onError).toHaveBeenCalledWith(AUDIO_PLAYBACK_ERROR_MESSAGE);
  });

  it('revoga ObjectURL e propaga erro recuperável se audio.play() falhar', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:hikid-play-reject');
    const revokeObjectURL = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const fakeAudio: PlayableAudioElement = {
      src: '',
      onended: null,
      onerror: null,
      play: vi.fn().mockRejectedValue(new Error('NotAllowedError')),
      pause: vi.fn(),
    };

    const player = new ResponseAudioPlayer({
      createAudio: () => fakeAudio,
    });

    await expect(
      player.play({
        mimeType: 'audio/wav',
        encoding: 'base64',
        data: 'UklGRg==',
      }),
    ).rejects.toThrow(AUDIO_PLAYBACK_ERROR_MESSAGE);

    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:hikid-play-reject');
  });
});
