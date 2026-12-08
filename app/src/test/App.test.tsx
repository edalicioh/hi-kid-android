import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { ResponseAudioPlayer, type PlayableAudioElement } from '../services/audioPlayer';
import { PushToTalkRecorder } from '../services/audioRecorder';
import type { SettingsStorageDriver } from '../services/settingsStorage';

const SYNTHETIC_TOKEN = 'test-token-placeholder-123456';
const SYNTHETIC_URL = 'http://servidor.local:8080';

function createMemoryStorageDriver(initial?: { baseUrl: string; token: string }): SettingsStorageDriver {
  let value: string | null = initial ? JSON.stringify(initial) : null;
  return {
    getItem: vi.fn(async () => value),
    setItem: vi.fn(async (_key, next) => {
      value = next;
    }),
    removeItem: vi.fn(async () => {
      value = null;
    }),
  };
}

function setupBrowserAudioEnvironment(options?: { denyMic?: boolean }) {
  const trackStop = vi.fn();
  const stream = {
    getTracks: () => [{ stop: trackStop } as unknown as MediaStreamTrack],
  } as unknown as MediaStream;

  const getUserMedia = options?.denyMic
    ? vi
        .fn()
        .mockRejectedValue(Object.assign(new Error('Denied'), { name: 'NotAllowedError' }))
    : vi.fn().mockResolvedValue(stream);

  let fakeNow = 5000;

  class MockMediaRecorder {
    static isTypeSupported = vi.fn((mime: string) => mime === 'audio/webm;codecs=opus');
    readonly mimeType = 'audio/webm;codecs=opus';
    state: RecordingState = 'inactive';
    ondataavailable: ((event: BlobEvent) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;

    start = vi.fn(() => {
      this.state = 'recording';
      fakeNow = 5000;
    });

    stop = vi.fn(() => {
      this.state = 'inactive';
      fakeNow = 6400; // 1400 ms (>= 300 ms)
      this.ondataavailable?.({
        data: new Blob(['fake-audio-data'], { type: this.mimeType }),
      } as BlobEvent);
      this.onstop?.();
    });
  }

  const recorder = new PushToTalkRecorder({
    mediaDevices: { getUserMedia },
    MediaRecorderClass: MockMediaRecorder as unknown as typeof MediaRecorder,
    now: () => fakeNow,
  });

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
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:hikid-app-test');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

  const fakeAudio: PlayableAudioElement = {
    src: '',
    onended: null,
    onerror: null,
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
  };

  const audioPlayer = new ResponseAudioPlayer({
    createAudio: () => fakeAudio,
  });

  return {
    recorder,
    audioPlayer,
    fakeAudio,
    trackStop,
    getUserMedia,
  };
}

describe('App', () => {
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let consoleWarnSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: vi.fn().mockResolvedValue({ state: 'prompt' }),
      },
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(),
      },
    });
    Object.defineProperty(globalThis, 'MediaRecorder', {
      configurable: true,
      writable: true,
      value: {
        isTypeSupported: () => true,
      },
    });
  });

  function assertNoSensitiveConsoleLogs(sensitiveValues: string[]) {
    const allCalls = [
      ...consoleLogSpy.mock.calls,
      ...consoleWarnSpy.mock.calls,
      ...consoleErrorSpy.mock.calls,
    ];
    const serialized = JSON.stringify(allCalls);
    for (const secret of sensitiveValues) {
      expect(serialized).not.toContain(secret);
    }
  }

  it('permite configurar servidor, testar conexão, conversar por voz e encerrar sessão sem vazar segredos', async () => {
    const user = userEvent.setup();
    const storageDriver = createMemoryStorageDriver();
    const { recorder, audioPlayer, fakeAudio } = setupBrowserAudioEnvironment();

    const fetchMock = vi.fn().mockImplementation(async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target.endsWith('/api/v1/auth/check')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            authenticated: true,
            limits: {
              maxAudioBytes: 1_048_576,
              maxDurationMs: 10_000,
              turnTimeoutMs: 45_000,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (target.endsWith('/api/v1/turns')) {
        return new Response(
          JSON.stringify({
            sessionId: '550e8400-e29b-41d4-a716-446655440000',
            transcript: 'Hello, my favorite color is blue.',
            replyText: 'Blue is awesome! What else do you like?',
            audio: {
              mimeType: 'audio/wav',
              encoding: 'base64',
              data: 'UklGRg==',
            },
            attribution: {
              tts: 'Kyutai pocket-tts (CC-BY-4.0)',
            },
            timingsMs: {
              stt: 1000,
              llm: 500,
              tts: 1100,
              total: 2600,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (target.includes('/api/v1/sessions/550e8400-e29b-41d4-a716-446655440000')) {
        return new Response(null, { status: 204 });
      }

      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <App
        recorder={recorder}
        audioPlayer={audioPlayer}
        storageDriver={storageDriver}
      />,
    );

    // Aviso D-13 e atribuição CC-BY-4.0 sempre visíveis na UI
    expect(screen.getByText(/Ambiente V1 de teste em rede local \(HTTP\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Voz: Kyutai pocket-tts \(CC-BY-4\.0\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Segurar para falar/i })).toBeDisabled();

    // Abre modal de configurações e testa conexão
    await user.click(screen.getByRole('button', { name: /^Configurações$/i }));
    await user.type(
      screen.getByLabelText(/Endereço do servidor local/i),
      `${SYNTHETIC_URL}/`,
    );
    await user.type(screen.getByLabelText(/^Token Bearer$/i), SYNTHETIC_TOKEN);
    await user.click(screen.getByRole('button', { name: /Testar conexão/i }));

    expect(await screen.findByText(/Conexão autenticada com sucesso!/i)).toBeInTheDocument();
    expect(screen.getByText(/10 s \(10000 ms\)/i)).toBeInTheDocument();

    // Salva e fecha modal
    await user.click(screen.getByRole('button', { name: /^Salvar$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const pttButton = screen.getByRole('button', { name: /Segurar para falar/i });
    expect(pttButton).toBeEnabled();

    // Executa turno push-to-talk completo
    fireEvent.pointerDown(pttButton, { pointerId: 1, pointerType: 'touch', button: 0 });
    await waitFor(() => {
      expect(screen.getByText(/Gravando\.\.\./i)).toBeInTheDocument();
    });

    fireEvent.pointerUp(pttButton, { pointerId: 1, pointerType: 'touch', button: 0 });

    expect(
      await screen.findByText('Hello, my favorite color is blue.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Blue is awesome! What else do you like?'),
    ).toBeInTheDocument();
    expect(fakeAudio.play).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Reproduzindo resposta/i)).toBeInTheDocument();

    // Conclui reprodução e testa "Ouvir novamente"
    fakeAudio.onended?.(new Event('ended'));

    await waitFor(() => {
      expect(
        screen.getByText(/Pronto — segure o botão para falar em inglês\./i),
      ).toBeInTheDocument();
    });

    const replayBtn = screen.getByRole('button', { name: /Ouvir novamente/i });
    await user.click(replayBtn);
    expect(fakeAudio.play).toHaveBeenCalledTimes(2);
    fakeAudio.onended?.(new Event('ended'));

    // Inicia nova conversa chamando DELETE /api/v1/sessions/:sessionId
    await user.click(screen.getByRole('button', { name: /Nova conversa/i }));

    await waitFor(() => {
      expect(
        screen.queryByText('Hello, my favorite color is blue.'),
      ).not.toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `${SYNTHETIC_URL}/api/v1/sessions/550e8400-e29b-41d4-a716-446655440000`,
      expect.objectContaining({ method: 'DELETE' }),
    );

    // Testa limpeza de credenciais no modal de configurações
    await user.click(screen.getByRole('button', { name: /^Configurações$/i }));
    await user.click(screen.getByRole('button', { name: /Limpar credenciais/i }));
    expect(
      await screen.findByText(/Credenciais removidas deste dispositivo\./i),
    ).toBeInTheDocument();
    expect(storageDriver.removeItem).toHaveBeenCalled();

    assertNoSensitiveConsoleLogs([
      SYNTHETIC_TOKEN,
      'Hello, my favorite color is blue.',
      'Blue is awesome! What else do you like?',
    ]);
  });

  it('recupera após erro da API e após microfone negado sem travar a interface', async () => {
    const user = userEvent.setup();
    const storageDriver = createMemoryStorageDriver({
      baseUrl: SYNTHETIC_URL,
      token: SYNTHETIC_TOKEN,
    });

    // 1. Teste de erro de microfone negado
    const deniedEnv = setupBrowserAudioEnvironment({ denyMic: true });
    const { unmount } = render(
      <App
        recorder={deniedEnv.recorder}
        audioPlayer={deniedEnv.audioPlayer}
        storageDriver={storageDriver}
      />,
    );

    const pttDenied = await screen.findByRole('button', { name: /Segurar para falar/i });
    await waitFor(() => expect(pttDenied).toBeEnabled());

    fireEvent.pointerDown(pttDenied, { pointerId: 1, button: 0 });
    expect(
      await screen.findByRole('status'),
    ).toHaveTextContent(/Permissão de microfone negada/i);

    await user.click(screen.getByRole('button', { name: /Tentar novamente/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Pronto/i);
    unmount();

    // 2. Teste de erro 502 da API e recuperação
    const okEnv = setupBrowserAudioEnvironment({ denyMic: false });
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            code: 'STT_UNAVAILABLE',
            message: 'Serviço de transcrição temporariamente indisponível.',
          },
        }),
        { status: 502, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <App
        recorder={okEnv.recorder}
        audioPlayer={okEnv.audioPlayer}
        storageDriver={storageDriver}
      />,
    );

    const pttOk = await screen.findByRole('button', { name: /Segurar para falar/i });
    await waitFor(() => expect(pttOk).toBeEnabled());

    fireEvent.pointerDown(pttOk, { pointerId: 2, button: 0 });
    await waitFor(() => expect(screen.getByText(/Gravando\.\.\./i)).toBeInTheDocument());
    fireEvent.pointerUp(pttOk, { pointerId: 2, button: 0 });

    expect(
      await screen.findByText('Serviço de transcrição temporariamente indisponível.'),
    ).toBeInTheDocument();
    expect(pttOk).toBeEnabled();

    assertNoSensitiveConsoleLogs([SYNTHETIC_TOKEN]);
  });

  it('cancela gravação em pointercancel e visibilitychange oculto liberando track sem enviar à API', async () => {
    const storageDriver = createMemoryStorageDriver({
      baseUrl: SYNTHETIC_URL,
      token: SYNTHETIC_TOKEN,
    });
    const env = setupBrowserAudioEnvironment();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(
      <App
        recorder={env.recorder}
        audioPlayer={env.audioPlayer}
        storageDriver={storageDriver}
      />,
    );

    const pttButton = await screen.findByRole('button', { name: /Segurar para falar/i });
    await waitFor(() => expect(pttButton).toBeEnabled());

    // pointercancel
    fireEvent.pointerDown(pttButton, { pointerId: 3, button: 0 });
    await waitFor(() => expect(screen.getByText(/Gravando\.\.\./i)).toBeInTheDocument());
    fireEvent.pointerCancel(pttButton, { pointerId: 3 });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /Gravação cancelada pela interrupção do toque\./i,
      );
    });
    expect(env.trackStop).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    // visibilitychange hidden
    fireEvent.pointerDown(pttButton, { pointerId: 4, button: 0 });
    await waitFor(() => expect(screen.getByText(/Gravando\.\.\./i)).toBeInTheDocument());

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /Gravação cancelada porque a tela ficou em segundo plano\./i,
      );
    });
    expect(fetchMock).not.toHaveBeenCalled();

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    assertNoSensitiveConsoleLogs([SYNTHETIC_TOKEN]);
  });
});
