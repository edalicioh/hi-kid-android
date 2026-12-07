import { ApiError } from '../errors.js';

export const MIN_AUDIO_BYTES = 100;
export const MIN_DURATION_MS = 300;

const ALLOWED_EXTENSIONS = new Set(['.m4a', '.wav', '.mp4', '.aac', '.webm', '.ogg']);

const ALLOWED_MIMES = new Set([
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/webm',
  'audio/ogg',
  'application/ogg',
  'application/octet-stream'
]);

function extractExtension(filename: string | undefined): string {
  if (!filename) return '';
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

function normalizeMime(mimetype: string | undefined): string {
  if (!mimetype) return '';
  return mimetype.split(';')[0]?.trim().toLowerCase() ?? '';
}

function hasValidAudioMagicBytes(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;

  // WAV: "RIFF" ... "WAVE"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return true;
  }

  // MP4 / M4A: "ftyp" at offset 4
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return true;
  }

  // OGG: "OggS"
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return true;
  }

  // WebM / EBML: 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return true;
  }

  // AAC ADTS frame sync: 12 bits 1111 1111 1111xxxx with layer 00
  const b0 = buffer[0] ?? 0;
  const b1 = buffer[1] ?? 0;
  if (b0 === 0xff && (b1 & 0xf6) === 0xf0) {
    return true;
  }

  return false;
}

/** Valida tipo, tamanho e assinatura binaria do audio enviado. */
export function validateAudioBuffer(params: {
  buffer: Buffer;
  filename?: string;
  mimetype?: string;
  maxAudioBytes: number;
}): void {
  const { buffer, filename, mimetype, maxAudioBytes } = params;

  if (buffer.length > maxAudioBytes) {
    throw new ApiError(
      413,
      'AUDIO_TOO_LARGE',
      'O arquivo de audio excede o limite maximo permitido.'
    );
  }

  if (buffer.length < MIN_AUDIO_BYTES) {
    throw new ApiError(
      400,
      'INVALID_AUDIO',
      'A gravacao enviada esta vazia ou curta demais. Tente falar novamente.'
    );
  }

  const mime = normalizeMime(mimetype);
  if (mime && !ALLOWED_MIMES.has(mime)) {
    throw new ApiError(
      400,
      'INVALID_AUDIO',
      'Formato de audio nao suportado. Use gravacao em M4A ou WAV.'
    );
  }

  const ext = extractExtension(filename);
  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    throw new ApiError(
      400,
      'INVALID_AUDIO',
      'Extensao de arquivo de audio nao suportada. Use M4A ou WAV.'
    );
  }

  if (!hasValidAudioMagicBytes(buffer)) {
    throw new ApiError(
      400,
      'INVALID_AUDIO',
      'Arquivo de audio invalido ou corrompido.'
    );
  }
}

/** Valida a duracao opcional informada pelo cliente (300 ms ate o limite configurado). */
export function validateOptionalDurationMs(
  rawDuration: unknown,
  maxDurationMs: number
): number | undefined {
  if (rawDuration === undefined || rawDuration === null || rawDuration === '') {
    return undefined;
  }

  const parsed = Number(rawDuration);
  if (!Number.isFinite(parsed) || parsed < MIN_DURATION_MS || parsed > maxDurationMs) {
    throw new ApiError(
      400,
      'AUDIO_TOO_LONG',
      `A duracao da gravacao deve ficar entre ${MIN_DURATION_MS} ms e ${maxDurationMs} ms.`
    );
  }

  return Math.round(parsed);
}
