import { ApiError } from '../errors.js';
import type { SttInput, SttProvider, SttResult, TtsInput, TtsProvider, TtsResult } from './types.js';

export interface M52ClientConfig {
  baseUrl: string;
  apiKey: string;
  sttModel: string;
  ttsModel: string;
  ttsVoice: string;
  pollIntervalMs: number;
}

interface M52JobResponse {
  id?: string;
  job_id?: string;
  status?: string;
  result?: unknown;
}

function isAbortLikeError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  );
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido na conversa. Tente novamente.'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = (): void => {
      clearTimeout(timer);
      reject(
        new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido na conversa. Tente novamente.')
      );
    };

    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function parseResultField(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed === 'object' && parsed !== null) {
      return parsed as Record<string, unknown>;
    }
    return {};
  }
  if (typeof raw === 'object' && raw !== null) {
    return raw as Record<string, unknown>;
  }
  return {};
}

/** Cliente HTTP para STT e TTS assincronos do M52 AI Home Server. */
export class M52Client implements SttProvider, TtsProvider {
  private readonly cfg: M52ClientConfig;

  constructor(cfg: M52ClientConfig) {
    this.cfg = cfg;
  }

  private authHeaders(): Record<string, string> {
    return { 'x-api-key': this.cfg.apiKey };
  }

  private async pollJob(
    jobId: string,
    failureCode: 'STT_UNAVAILABLE' | 'TTS_UNAVAILABLE',
    failureMessage: string,
    signal: AbortSignal
  ): Promise<Record<string, unknown>> {
    while (!signal.aborted) {
      await sleepWithAbort(this.cfg.pollIntervalMs, signal);

      let res: Response;
      try {
        res = await fetch(`${this.cfg.baseUrl}/api/v1/jobs/${encodeURIComponent(jobId)}`, {
          method: 'GET',
          headers: this.authHeaders(),
          signal
        });
      } catch (err) {
        if (signal.aborted || isAbortLikeError(err)) {
          throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido ao aguardar o servidor de audio.');
        }
        throw new ApiError(502, failureCode, failureMessage);
      }

      if (!res.ok) {
        throw new ApiError(502, failureCode, failureMessage);
      }

      const job = (await res.json()) as M52JobResponse;
      if (job.status === 'completed' || job.status === 'done' || job.status === 'succeeded') {
        return parseResultField(job.result);
      }
      if (job.status === 'failed' || job.status === 'error') {
        throw new ApiError(502, failureCode, failureMessage);
      }
    }

    throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido ao aguardar o servidor de audio.');
  }

  async transcribe(input: SttInput): Promise<SttResult> {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(input.audioBuffer)], {
      type: input.mimetype || 'application/octet-stream'
    });
    form.append('file', blob, input.filename || 'audio.m4a');
    form.append('language', 'en');
    form.append('format', 'json');
    form.append('model', this.cfg.sttModel);

    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl}/api/v1/stt/transcribe`, {
        method: 'POST',
        headers: this.authHeaders(),
        body: form,
        signal: input.signal
      });
    } catch (err) {
      if (input.signal.aborted || isAbortLikeError(err)) {
        throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido no reconhecimento de fala.');
      }
      throw new ApiError(502, 'STT_UNAVAILABLE', 'Servico de transcricao indisponivel no momento.');
    }

    if (!res.ok) {
      throw new ApiError(502, 'STT_UNAVAILABLE', 'Servico de transcricao indisponivel no momento.');
    }

    const created = (await res.json()) as M52JobResponse;
    const jobId = created.id ?? created.job_id;
    if (!jobId) {
      throw new ApiError(502, 'STT_UNAVAILABLE', 'Resposta invalida do servico de transcricao.');
    }

    const result = await this.pollJob(
      jobId,
      'STT_UNAVAILABLE',
      'Falha ao processar o reconhecimento de fala.',
      input.signal
    );
    const text = typeof result.text === 'string' ? result.text.trim() : '';
    return { text };
  }

  async synthesize(input: TtsInput): Promise<TtsResult> {
    let res: Response;
    try {
      res = await fetch(`${this.cfg.baseUrl}/api/v1/tts/generate`, {
        method: 'POST',
        headers: {
          ...this.authHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          text: input.text,
          language: 'en',
          voice: this.cfg.ttsVoice,
          speed: 1.0,
          model: this.cfg.ttsModel,
          format: 'wav'
        }),
        signal: input.signal
      });
    } catch (err) {
      if (input.signal.aborted || isAbortLikeError(err)) {
        throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido ao gerar a resposta em audio.');
      }
      throw new ApiError(502, 'TTS_UNAVAILABLE', 'Servico de sintese de voz indisponivel no momento.');
    }

    if (!res.ok) {
      throw new ApiError(502, 'TTS_UNAVAILABLE', 'Servico de sintese de voz indisponivel no momento.');
    }

    const created = (await res.json()) as M52JobResponse;
    const jobId = created.id ?? created.job_id;
    if (!jobId) {
      throw new ApiError(502, 'TTS_UNAVAILABLE', 'Resposta invalida do servico de sintese de voz.');
    }

    const result = await this.pollJob(
      jobId,
      'TTS_UNAVAILABLE',
      'Falha ao gerar o audio de resposta.',
      input.signal
    );

    const files = Array.isArray(result.files) ? result.files : [];
    const firstFile = files[0] as Record<string, unknown> | undefined;
    const fileId = typeof firstFile?.file_id === 'string' ? firstFile.file_id : '';
    if (!fileId) {
      throw new ApiError(502, 'TTS_UNAVAILABLE', 'Audio de resposta nao encontrado no servidor.');
    }

    let dlRes: Response;
    try {
      dlRes = await fetch(
        `${this.cfg.baseUrl}/api/v1/files/${encodeURIComponent(fileId)}/content`,
        {
          method: 'GET',
          headers: this.authHeaders(),
          signal: input.signal
        }
      );
    } catch (err) {
      if (input.signal.aborted || isAbortLikeError(err)) {
        throw new ApiError(504, 'UPSTREAM_TIMEOUT', 'Tempo limite excedido ao baixar o audio de resposta.');
      }
      throw new ApiError(502, 'TTS_UNAVAILABLE', 'Nao foi possivel baixar o audio de resposta.');
    }

    if (!dlRes.ok) {
      throw new ApiError(502, 'TTS_UNAVAILABLE', 'Nao foi possivel baixar o audio de resposta.');
    }

    const arrayBuf = await dlRes.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuf);
    if (audioBuffer.length === 0) {
      throw new ApiError(502, 'TTS_UNAVAILABLE', 'Audio de resposta retornado vazio.');
    }

    return { audioBuffer, mimeType: 'audio/wav' };
  }
}
