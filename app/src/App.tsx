import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ApiClientError,
  checkAuth,
  DEFAULT_SERVER_LIMITS,
  deleteSession,
  sendTurn,
} from './services/apiClient';
import { ResponseAudioPlayer } from './services/audioPlayer';
import {
  MICROPHONE_DENIED_INSTRUCTIONS,
  MicrophoneAccessError,
  PushToTalkRecorder,
  queryMicrophonePermission,
  type MicrophonePermissionState,
  type RecordingOutcome,
} from './services/audioRecorder';
import {
  clearSettings,
  loadSettings,
  saveSettings,
  type SettingsStorageDriver,
  validateAndNormalizeSettings,
} from './services/settingsStorage';
import type {
  ConversationMessage,
  ConversationState,
  ServerConfig,
  ServerLimits,
} from './types/api';

export interface AppProps {
  recorder?: PushToTalkRecorder;
  audioPlayer?: ResponseAudioPlayer;
  storageDriver?: SettingsStorageDriver;
}

const DEFAULT_ATTRIBUTION = 'Kyutai pocket-tts (CC-BY-4.0)';

function formatRemainingSeconds(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${seconds} s`;
}

function formatBytesToKb(bytes: number): string {
  return `${Math.round(bytes / 1024)} KB`;
}

function extractReadableError(error: unknown): string {
  if (error instanceof ApiClientError || error instanceof MicrophoneAccessError) {
    return error.message;
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return 'Ocorreu um erro inesperado. Tente novamente.';
}

export function App({
  recorder: injectedRecorder,
  audioPlayer: injectedPlayer,
  storageDriver,
}: AppProps) {
  const recorder = useMemo(
    () => injectedRecorder ?? new PushToTalkRecorder(),
    [injectedRecorder],
  );
  const audioPlayer = useMemo(
    () => injectedPlayer ?? new ResponseAudioPlayer(),
    [injectedPlayer],
  );

  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [limits, setLimits] = useState<ServerLimits>(DEFAULT_SERVER_LIMITS);
  const [appState, setAppState] = useState<ConversationState>('unconfigured');
  const [statusMessage, setStatusMessage] = useState<string>(
    'Configure o servidor local para começar.',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micPermission, setMicPermission] =
    useState<MicrophonePermissionState>('prompt');
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [attributionText, setAttributionText] = useState<string>(DEFAULT_ATTRIBUTION);
  const [hasReplayAudio, setHasReplayAudio] = useState<boolean>(false);
  const [remainingMs, setRemainingMs] = useState<number>(
    DEFAULT_SERVER_LIMITS.maxDurationMs,
  );
  const [isResettingSession, setIsResettingSession] = useState<boolean>(false);

  // Estado do modal de configurações
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [draftUrl, setDraftUrl] = useState<string>('');
  const [draftToken, setDraftToken] = useState<string>('');
  const [showToken, setShowToken] = useState<boolean>(false);
  const [isTestingConnection, setIsTestingConnection] = useState<boolean>(false);
  const [settingsFeedback, setSettingsFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
    limits?: ServerLimits;
  } | null>(null);

  const configRef = useRef<ServerConfig | null>(config);
  const sessionIdRef = useRef<string | undefined>(sessionId);
  const limitsRef = useRef<ServerLimits>(limits);
  const isPressHeldRef = useRef<boolean>(false);
  const activePointerIdRef = useRef<number | null>(null);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeTurnAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef<boolean>(true);

  configRef.current = config;
  sessionIdRef.current = sessionId;
  limitsRef.current = limits;

  const stopCountdown = useCallback(() => {
    if (countdownIntervalRef.current !== null) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }, []);

  const syncReadyState = useCallback((activeConfig: ServerConfig | null) => {
    if (!activeConfig) {
      setAppState('unconfigured');
      setStatusMessage('Configure o servidor local para começar.');
      return;
    }
    setAppState('idle');
    setStatusMessage('Pronto — segure o botão para falar em inglês.');
  }, []);

  useEffect(() => {
    isMountedRef.current = true;

    void (async () => {
      const [storedConfig, perm] = await Promise.all([
        loadSettings(storageDriver),
        queryMicrophonePermission(),
      ]);

      if (!isMountedRef.current) {
        return;
      }

      setMicPermission(perm);

      if (storedConfig) {
        setConfig(storedConfig);
        setDraftUrl(storedConfig.baseUrl);
        setDraftToken(storedConfig.token);
        setAppState('idle');
        setStatusMessage('Pronto — segure o botão para falar em inglês.');
      } else {
        setAppState('unconfigured');
        setStatusMessage('Configure o servidor local para começar.');
      }
    })();

    return () => {
      isMountedRef.current = false;
      stopCountdown();
      activeTurnAbortRef.current?.abort();
      recorder.cancel();
      audioPlayer.clear();
    };
  }, [audioPlayer, recorder, stopCountdown, storageDriver]);

  const playTurnAudio = useCallback(
    async (payload: Parameters<ResponseAudioPlayer['play']>[0]) => {
      setHasReplayAudio(true);
      setAppState('speaking');
      setStatusMessage('Reproduzindo resposta...');
      setErrorMessage(null);

      try {
        await audioPlayer.play(payload, {
          onEnded: () => {
            if (!isMountedRef.current) {
              return;
            }
            syncReadyState(configRef.current);
          },
          onError: (message) => {
            if (!isMountedRef.current) {
              return;
            }
            setAppState('error');
            setErrorMessage(message);
            setStatusMessage(message);
          },
        });
      } catch (error) {
        if (!isMountedRef.current) {
          return;
        }
        const message = extractReadableError(error);
        setAppState('error');
        setErrorMessage(message);
        setStatusMessage(message);
      }
    },
    [audioPlayer, syncReadyState],
  );

  const submitRecordedAudio = useCallback(
    async (outcome: Extract<RecordingOutcome, { status: 'recorded' }>) => {
      const activeConfig = configRef.current;
      if (!activeConfig) {
        setAppState('unconfigured');
        setStatusMessage('Configure o servidor local para começar.');
        return;
      }

      setAppState('processing');
      setErrorMessage(null);
      setStatusMessage('Enviando áudio e aguardando resposta...');

      const controller = new AbortController();
      activeTurnAbortRef.current = controller;

      try {
        const response = await sendTurn(
          activeConfig,
          {
            audioBlob: outcome.audioBlob,
            filename: outcome.filename,
            sessionId: sessionIdRef.current,
            durationMs: outcome.durationMs,
            timeoutMs: limitsRef.current.turnTimeoutMs,
          },
          controller.signal,
        );

        if (!isMountedRef.current) {
          return;
        }

        setSessionId(response.sessionId);
        if (response.attribution?.tts) {
          setAttributionText(response.attribution.tts);
        }

        const nowTs = Date.now();
        setMessages((prev) => [
          ...prev,
          {
            id: `u-${nowTs}-${prev.length}`,
            role: 'user',
            text: response.transcript,
            createdAt: nowTs,
          },
          {
            id: `a-${nowTs}-${prev.length + 1}`,
            role: 'assistant',
            text: response.replyText,
            createdAt: nowTs + 1,
          },
        ]);

        await playTurnAudio(response.audio);
      } catch (error) {
        if (!isMountedRef.current) {
          return;
        }
        if (error instanceof ApiClientError && error.code === 'ABORTED') {
          syncReadyState(configRef.current);
          return;
        }
        const message = extractReadableError(error);
        setAppState('error');
        setErrorMessage(message);
        setStatusMessage(message);
      } finally {
        if (activeTurnAbortRef.current === controller) {
          activeTurnAbortRef.current = null;
        }
      }
    },
    [playTurnAudio, syncReadyState],
  );

  const handleRecordingOutcome = useCallback(
    async (outcome: RecordingOutcome) => {
      stopCountdown();

      if (!isMountedRef.current) {
        return;
      }

      if (outcome.status === 'cancelled') {
        syncReadyState(configRef.current);
        return;
      }

      if (outcome.status === 'too_short') {
        setAppState('error');
        setErrorMessage(outcome.message);
        setStatusMessage(outcome.message);
        return;
      }

      if (outcome.status === 'error') {
        if (outcome.code === 'PERMISSION_DENIED') {
          setMicPermission('denied');
        }
        setAppState('error');
        setErrorMessage(outcome.message);
        setStatusMessage(outcome.message);
        return;
      }

      await submitRecordedAudio(outcome);
    },
    [stopCountdown, submitRecordedAudio, syncReadyState],
  );

  const cancelActiveRecording = useCallback(
    (reasonMessage?: string) => {
      if (!isPressHeldRef.current && !recorder.isRecording()) {
        return;
      }

      isPressHeldRef.current = false;
      activePointerIdRef.current = null;
      stopCountdown();
      recorder.cancel();

      if (!isMountedRef.current) {
        return;
      }

      if (reasonMessage) {
        setAppState('error');
        setErrorMessage(reasonMessage);
        setStatusMessage(reasonMessage);
      } else {
        syncReadyState(configRef.current);
      }
    },
    [recorder, stopCountdown, syncReadyState],
  );

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        cancelActiveRecording(
          'Gravação cancelada porque a tela ficou em segundo plano.',
        );
      }
    };

    const handleWindowBlur = () => {
      cancelActiveRecording('Gravação cancelada ao perder o foco da janela.');
    };

    const handlePageHide = () => {
      cancelActiveRecording();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [cancelActiveRecording]);

  const startRecording = useCallback(async () => {
    const activeConfig = configRef.current;
    if (!activeConfig) {
      setAppState('unconfigured');
      setStatusMessage('Configure o servidor local para começar.');
      return;
    }

    if (appState === 'processing' || recorder.isRecording()) {
      return;
    }

    audioPlayer.stop();
    isPressHeldRef.current = true;
    setErrorMessage(null);

    const maxDurationMs = limitsRef.current.maxDurationMs;
    const recordingStartTime = Date.now();
    setRemainingMs(maxDurationMs);

    try {
      await recorder.start({
        maxDurationMs,
        onAutoStop: (outcome) => {
          isPressHeldRef.current = false;
          activePointerIdRef.current = null;
          void handleRecordingOutcome(outcome);
        },
      });
    } catch (error) {
      isPressHeldRef.current = false;
      activePointerIdRef.current = null;
      stopCountdown();

      if (!isMountedRef.current) {
        return;
      }

      if (error instanceof MicrophoneAccessError && error.code === 'PERMISSION_DENIED') {
        setMicPermission('denied');
      }
      const message = extractReadableError(error);
      setAppState('error');
      setErrorMessage(message);
      setStatusMessage(message);
      return;
    }

    if (!isMountedRef.current) {
      recorder.cancel();
      return;
    }

    setMicPermission('granted');

    // Caso o usuário tenha soltado o botão antes da permissão/gravação iniciar.
    if (!isPressHeldRef.current) {
      const earlyOutcome = await recorder.stop();
      await handleRecordingOutcome(earlyOutcome);
      return;
    }

    setAppState('recording');
    setStatusMessage(`Gravando... ${formatRemainingSeconds(maxDurationMs)}`);

    stopCountdown();
    countdownIntervalRef.current = setInterval(() => {
      const elapsed = Date.now() - recordingStartTime;
      const nextRemaining = Math.max(0, maxDurationMs - elapsed);
      setRemainingMs(nextRemaining);
      setStatusMessage(`Gravando... ${formatRemainingSeconds(nextRemaining)}`);
    }, 250);
  }, [
    appState,
    audioPlayer,
    handleRecordingOutcome,
    recorder,
    stopCountdown,
  ]);

  const stopRecording = useCallback(async () => {
    if (!isPressHeldRef.current && !recorder.isRecording()) {
      return;
    }

    isPressHeldRef.current = false;
    activePointerIdRef.current = null;
    stopCountdown();

    if (!recorder.isRecording()) {
      return;
    }

    const outcome = await recorder.stop();
    await handleRecordingOutcome(outcome);
  }, [handleRecordingOutcome, recorder, stopCountdown]);

  const handlePttPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    if (appState === 'unconfigured' || appState === 'processing') {
      return;
    }

    const pointerId = typeof event.pointerId === 'number' ? event.pointerId : null;
    activePointerIdRef.current = pointerId;
    if (pointerId !== null) {
      try {
        event.currentTarget.setPointerCapture?.(pointerId);
      } catch {
        // Alguns ambientes de teste não implementam setPointerCapture.
      }
    }

    void startRecording();
  };

  const handlePttPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const pointerId = typeof event.pointerId === 'number' ? event.pointerId : null;
    if (
      activePointerIdRef.current !== null &&
      pointerId !== null &&
      activePointerIdRef.current !== pointerId
    ) {
      return;
    }
    void stopRecording();
  };

  const handlePttPointerCancel = () => {
    cancelActiveRecording('Gravação cancelada pela interrupção do toque.');
  };

  const handlePttKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
      event.preventDefault();
      if (!isPressHeldRef.current) {
        void startRecording();
      }
    }
  };

  const handlePttKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      void stopRecording();
    }
  };

  const handleOpenSettings = () => {
    setDraftUrl(config?.baseUrl ?? '');
    setDraftToken(config?.token ?? '');
    setSettingsFeedback(null);
    setShowToken(false);
    setIsSettingsOpen(true);
  };

  const handleTestConnection = async () => {
    const validation = validateAndNormalizeSettings(draftUrl, draftToken);
    if (!validation.ok) {
      setSettingsFeedback({ kind: 'error', message: validation.error });
      return;
    }

    setIsTestingConnection(true);
    setSettingsFeedback(null);

    try {
      const response = await checkAuth(validation.value);
      if (!isMountedRef.current) {
        return;
      }
      setLimits(response.limits);
      setSettingsFeedback({
        kind: 'success',
        message: 'Conexão autenticada com sucesso!',
        limits: response.limits,
      });
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      setSettingsFeedback({
        kind: 'error',
        message: extractReadableError(error),
      });
    } finally {
      if (isMountedRef.current) {
        setIsTestingConnection(false);
      }
    }
  };

  const handleSaveSettings = async () => {
    const validation = validateAndNormalizeSettings(draftUrl, draftToken);
    if (!validation.ok) {
      setSettingsFeedback({ kind: 'error', message: validation.error });
      return;
    }

    try {
      const saved = await saveSettings(validation.value, storageDriver);
      if (!isMountedRef.current) {
        return;
      }
      setConfig(saved);
      setDraftUrl(saved.baseUrl);
      setDraftToken(saved.token);
      setErrorMessage(null);
      syncReadyState(saved);
      setIsSettingsOpen(false);
    } catch (error) {
      setSettingsFeedback({
        kind: 'error',
        message: extractReadableError(error),
      });
    }
  };

  const handleClearCredentials = async () => {
    activeTurnAbortRef.current?.abort();
    recorder.cancel();
    audioPlayer.clear();
    await clearSettings(storageDriver);

    if (!isMountedRef.current) {
      return;
    }

    setConfig(null);
    setSessionId(undefined);
    setMessages([]);
    setHasReplayAudio(false);
    setDraftUrl('');
    setDraftToken('');
    setErrorMessage(null);
    setSettingsFeedback({
      kind: 'success',
      message: 'Credenciais removidas deste dispositivo.',
    });
    syncReadyState(null);
  };

  const handleNewConversation = async () => {
    if (isResettingSession) {
      return;
    }

    setIsResettingSession(true);
    activeTurnAbortRef.current?.abort();
    stopCountdown();
    recorder.cancel();
    audioPlayer.clear();
    isPressHeldRef.current = false;
    activePointerIdRef.current = null;

    const currentSessionId = sessionIdRef.current;
    const currentConfig = configRef.current;

    setSessionId(undefined);
    setMessages([]);
    setHasReplayAudio(false);

    if (currentSessionId && currentConfig) {
      try {
        await deleteSession(currentConfig, currentSessionId);
        if (!isMountedRef.current) {
          return;
        }
        setErrorMessage(null);
        syncReadyState(currentConfig);
      } catch (error) {
        if (!isMountedRef.current) {
          return;
        }
        const warning = `Conversa limpa na tela, mas o servidor retornou aviso: ${extractReadableError(error)}`;
        setAppState('error');
        setErrorMessage(warning);
        setStatusMessage(warning);
      } finally {
        if (isMountedRef.current) {
          setIsResettingSession(false);
        }
      }
      return;
    }

    setErrorMessage(null);
    syncReadyState(currentConfig);
    setIsResettingSession(false);
  };

  const handleStopAudio = () => {
    audioPlayer.stop();
    syncReadyState(configRef.current);
  };

  const handleReplayAudio = async () => {
    const audioStarted = audioPlayer.hasLastAudio();
    if (!audioStarted) {
      return;
    }

    setAppState('speaking');
    setStatusMessage('Reproduzindo resposta...');
    setErrorMessage(null);

    try {
      await audioPlayer.replayLast({
        onEnded: () => {
          if (!isMountedRef.current) {
            return;
          }
          syncReadyState(configRef.current);
        },
        onError: (message) => {
          if (!isMountedRef.current) {
            return;
          }
          setAppState('error');
          setErrorMessage(message);
          setStatusMessage(message);
        },
      });
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }
      const message = extractReadableError(error);
      setAppState('error');
      setErrorMessage(message);
      setStatusMessage(message);
    }
  };

  const stateBadgeLabel = {
    unconfigured: 'Sem servidor',
    idle: 'Pronto',
    recording: 'Gravando',
    processing: 'Processando',
    speaking: 'Falando',
    error: 'Atenção',
  }[appState];

  const isPttDisabled = appState === 'unconfigured' || appState === 'processing';

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <h1 className="brand-title">HiKid</h1>
          <p className="brand-subtitle">Prática de inglês por voz na rede local</p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleNewConversation()}
            disabled={isResettingSession}
          >
            Nova conversa
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleOpenSettings}
          >
            Configurações
          </button>
        </div>
      </header>

      <aside className="notice-banner" aria-label="Aviso do ambiente de teste">
        Ambiente V1 de teste em rede local (HTTP) — somente para testes técnicos/adultos,
        sem dados pessoais ou uso infantil real.
      </aside>

      <section
        className={`status-card ${
          appState === 'recording'
            ? 'status-card--recording'
            : appState === 'speaking'
              ? 'status-card--speaking'
              : appState === 'error'
                ? 'status-card--error'
                : ''
        }`}
        aria-label="Estado atual"
      >
        <div className="status-row">
          <span
            className={`status-pill ${
              appState === 'recording'
                ? 'status-pill--recording'
                : appState === 'speaking'
                  ? 'status-pill--speaking'
                  : appState === 'processing'
                    ? 'status-pill--processing'
                    : appState === 'error'
                      ? 'status-pill--error'
                      : ''
            }`}
          >
            {stateBadgeLabel}
          </span>

          <span className="connection-meta">
            {config
              ? 'Servidor configurado'
              : 'Servidor não configurado'}
            {' • '}
            {micPermission === 'denied'
              ? 'Microfone bloqueado'
              : micPermission === 'granted'
                ? 'Microfone liberado'
                : micPermission === 'unsupported'
                  ? 'Microfone indisponível'
                  : 'Microfone sob permissão'}
          </span>
        </div>

        <p className="status-message" role="status" aria-live="polite">
          {statusMessage}
        </p>

        {micPermission === 'denied' && (
          <p className="ptt-hint">{MICROPHONE_DENIED_INSTRUCTIONS}</p>
        )}

        {(appState === 'unconfigured' || appState === 'error' || errorMessage) && (
          <div className="error-actions">
            {appState === 'unconfigured' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleOpenSettings}
              >
                Configurar servidor
              </button>
            )}
            {appState === 'error' && config && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setErrorMessage(null);
                    syncReadyState(config);
                  }}
                >
                  Tentar novamente
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleOpenSettings}
                >
                  Ajustar configurações
                </button>
              </>
            )}
          </div>
        )}
      </section>

      <main className="conversation-panel" aria-label="Histórico da conversa">
        <div className="section-header">
          <h2 className="section-title">Conversa desta sessão</h2>
          <div className="header-actions">
            {appState === 'speaking' && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleStopAudio}
              >
                Parar áudio
              </button>
            )}
            {hasReplayAudio && appState !== 'speaking' && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleReplayAudio()}
                disabled={appState === 'recording' || appState === 'processing'}
              >
                Ouvir novamente
              </button>
            )}
          </div>
        </div>

        {messages.length === 0 ? (
          <p className="empty-state">
            Nenhuma fala nesta sessão ainda. Quando estiver pronto, segure o botão
            abaixo e fale uma frase curta em inglês.
          </p>
        ) : (
          <ol className="message-list">
            {messages.map((msg) => (
              <li
                key={msg.id}
                className={`message-item ${
                  msg.role === 'user'
                    ? 'message-item--user'
                    : 'message-item--assistant'
                }`}
              >
                <span className="message-author">
                  {msg.role === 'user' ? 'Você' : 'HiKid'}
                </span>
                <p className="message-text" lang="en">
                  {msg.text}
                </p>
              </li>
            ))}
          </ol>
        )}
      </main>

      <section className="ptt-dock" aria-label="Controle de voz">
        <button
          type="button"
          className={`ptt-button ${
            appState === 'recording' ? 'ptt-button--recording' : ''
          }`}
          disabled={isPttDisabled}
          aria-pressed={appState === 'recording'}
          aria-label={
            appState === 'recording'
              ? `Gravando voz, ${formatRemainingSeconds(remainingMs)} restantes. Solte para enviar.`
              : 'Segurar para falar em inglês'
          }
          onPointerDown={handlePttPointerDown}
          onPointerUp={handlePttPointerUp}
          onPointerCancel={handlePttPointerCancel}
          onKeyDown={handlePttKeyDown}
          onKeyUp={handlePttKeyUp}
          onContextMenu={(event) => event.preventDefault()}
        >
          {appState === 'recording' ? 'Solte para enviar' : 'Segurar para falar'}
        </button>

        <p className="ptt-hint">
          {appState === 'recording'
            ? `Limite máximo: ${formatRemainingSeconds(remainingMs)} restantes`
            : `Segure por pelo menos 0,3 s (máx. ${Math.round(limits.maxDurationMs / 1000)} s). O diálogo fica somente na memória desta sessão.`}
        </p>
      </section>

      <footer className="app-footer">
        <p>Voz: {attributionText}</p>
        <p>Conversa em inglês • Interface e mensagens em português do Brasil (pt-BR)</p>
      </footer>

      {isSettingsOpen && (
        <div className="modal-backdrop">
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-modal-title"
          >
            <div className="modal-header">
              <h2 id="settings-modal-title" className="modal-title">
                Configurações do servidor
              </h2>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setIsSettingsOpen(false)}
              >
                Fechar
              </button>
            </div>

            <div className="feedback-box feedback-box--info">
              Na V1 de teste (D-13 / RNF-09), o endereço e o token ficam salvos apenas no
              armazenamento local do app, sem criptografia em keystore nativo. Use apenas
              em rede local isolada e sem dados pessoais.
            </div>

            <div className="field-group">
              <label htmlFor="server-url-input" className="field-label">
                Endereço do servidor local
              </label>
              <input
                id="server-url-input"
                type="url"
                className="field-input"
                placeholder="http://192.168.x.x:8080"
                value={draftUrl}
                onChange={(event) => setDraftUrl(event.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>

            <div className="field-group">
              <label htmlFor="server-token-input" className="field-label">
                Token Bearer
              </label>
              <div className="token-row">
                <input
                  id="server-token-input"
                  type={showToken ? 'text' : 'password'}
                  className="field-input"
                  placeholder="Mínimo de 16 caracteres"
                  value={draftToken}
                  onChange={(event) => setDraftToken(event.target.value)}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowToken((prev) => !prev)}
                  aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
                >
                  {showToken ? 'Ocultar' : 'Mostrar'}
                </button>
              </div>
            </div>

            {settingsFeedback && (
              <div
                className={`feedback-box ${
                  settingsFeedback.kind === 'success'
                    ? 'feedback-box--success'
                    : 'feedback-box--error'
                }`}
                role="status"
              >
                <p style={{ margin: 0 }}>{settingsFeedback.message}</p>
                {settingsFeedback.limits && (
                  <ul className="limits-list">
                    <li>
                      Duração máxima de fala:{' '}
                      {Math.round(settingsFeedback.limits.maxDurationMs / 1000)} s (
                      {settingsFeedback.limits.maxDurationMs} ms)
                    </li>
                    <li>
                      Tamanho máximo de áudio:{' '}
                      {formatBytesToKb(settingsFeedback.limits.maxAudioBytes)} (
                      {settingsFeedback.limits.maxAudioBytes} bytes)
                    </li>
                    <li>
                      Tempo limite do turno:{' '}
                      {Math.round(settingsFeedback.limits.turnTimeoutMs / 1000)} s (
                      {settingsFeedback.limits.turnTimeoutMs} ms)
                    </li>
                  </ul>
                )}
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => void handleClearCredentials()}
              >
                Limpar credenciais
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleTestConnection()}
                disabled={isTestingConnection}
              >
                {isTestingConnection ? 'Testando...' : 'Testar conexão'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleSaveSettings()}
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
