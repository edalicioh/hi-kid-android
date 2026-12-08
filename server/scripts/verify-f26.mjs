import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EXPECTED_ATTRIBUTION = 'Kyutai pocket-tts (CC-BY-4.0)';
const DEFAULT_MAX_AUDIO_BYTES = 1_048_576;

const MIME_BY_EXT = {
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg'
};

function parseCliArgs(argv) {
  let audioPath;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--audio') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('O argumento --audio exige o caminho de um arquivo de audio.');
      }
      audioPath = next;
      i += 1;
    } else if (arg?.startsWith('--audio=')) {
      const value = arg.slice('--audio='.length).trim();
      if (!value) {
        throw new Error('O argumento --audio= exige o caminho de um arquivo de audio.');
      }
      audioPath = value;
    } else if (arg === '--help' || arg === '-h') {
      return { help: true, audioPath: undefined };
    } else {
      throw new Error(`Argumento desconhecido: ${arg}`);
    }
  }
  return { help: false, audioPath };
}

function validateEnv(env) {
  const rawUrl = (env.HIKID_API_URL ?? '').trim();
  if (!rawUrl) {
    throw new Error(
      'Variavel de ambiente obrigatoria ausente: HIKID_API_URL (ex.: http://<IP_DO_SERVIDOR>:8080).'
    );
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error('HIKID_API_URL nao e uma URL valida.');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('HIKID_API_URL deve utilizar protocolo http ou https.');
  }

  const token = (env.HIKID_API_TOKEN ?? '').trim();
  if (token.length < 16) {
    throw new Error(
      'Variavel de ambiente obrigatoria ausente ou curta: HIKID_API_TOKEN (minimo 16 caracteres).'
    );
  }

  return {
    baseUrl: rawUrl.replace(/\/+$/, ''),
    token
  };
}

async function readJsonSafe(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function assertCondition(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function hasRiffWaveHeader(buf) {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

/** Executa a suite sanitizada de verificacao F2.6 contra uma instancia da API HiKid. */
export async function runVerifyF26(options = {}) {
  const env = options.env ?? process.env;
  const argv = options.argv ?? process.argv.slice(2);
  const log = options.log ?? console.log;

  const parsedArgs = parseCliArgs(argv);
  if (parsedArgs.help) {
    log('Uso: npm run verify:f26 -- [--audio <caminho_arquivo_audio>]');
    log('Variaveis obrigatorias: HIKID_API_URL e HIKID_API_TOKEN');
    return { ok: true, help: true };
  }

  const { baseUrl, token } = validateEnv(env);
  const authHeaders = { Authorization: `Bearer ${token}` };

  // 1. GET /health
  const healthRes = await fetch(`${baseUrl}/health`, { method: 'GET' });
  const healthJson = await readJsonSafe(healthRes);
  assertCondition(
    healthRes.status === 200 &&
      healthJson?.status === 'ok' &&
      healthJson?.service === 'hikid-api',
    `[1/7] Falha em GET /health: esperado status 200 com {status:'ok',service:'hikid-api'}, recebido ${healthRes.status}.`
  );
  log(`[1/7] GET /health -> status=${healthRes.status}, ok=true`);

  // 2. GET /api/v1/auth/check sem Authorization
  const unauthRes = await fetch(`${baseUrl}/api/v1/auth/check`, { method: 'GET' });
  const unauthJson = await readJsonSafe(unauthRes);
  assertCondition(
    unauthRes.status === 401 && unauthJson?.error?.code === 'UNAUTHORIZED',
    `[2/7] Falha em GET /api/v1/auth/check sem token: esperado 401 UNAUTHORIZED, recebido ${unauthRes.status} (${unauthJson?.error?.code ?? 'sem codigo'}).`
  );
  log(`[2/7] GET /api/v1/auth/check (sem token) -> status=${unauthRes.status}, code=${unauthJson.error.code}`);

  // 3. GET /api/v1/auth/check com Bearer
  const authRes = await fetch(`${baseUrl}/api/v1/auth/check`, {
    method: 'GET',
    headers: authHeaders
  });
  const authJson = await readJsonSafe(authRes);
  assertCondition(
    authRes.status === 200 &&
      authJson?.status === 'ok' &&
      authJson?.authenticated === true &&
      typeof authJson?.limits === 'object' &&
      authJson.limits !== null,
    `[3/7] Falha em GET /api/v1/auth/check com token: esperado 200 autenticado, recebido ${authRes.status}.`
  );
  const limits = authJson.limits;
  log(
    `[3/7] GET /api/v1/auth/check (autenticado) -> status=${authRes.status}, limits=${JSON.stringify(limits)}`
  );

  // 4. POST /api/v1/turns com arquivo invalido (400 INVALID_AUDIO)
  const invalidPayload = Buffer.from('INVALID_AUDIO_PLAIN_TEXT_DISGUISED_AS_WAV_'.repeat(4), 'utf8');
  const invalidForm = new FormData();
  invalidForm.append('audio', new Blob([invalidPayload], { type: 'audio/wav' }), 'invalid.wav');
  const invalidRes = await fetch(`${baseUrl}/api/v1/turns`, {
    method: 'POST',
    headers: authHeaders,
    body: invalidForm
  });
  const invalidJson = await readJsonSafe(invalidRes);
  assertCondition(
    invalidRes.status === 400 && invalidJson?.error?.code === 'INVALID_AUDIO',
    `[4/7] Falha em POST /api/v1/turns (audio invalido): esperado 400 INVALID_AUDIO, recebido ${invalidRes.status} (${invalidJson?.error?.code ?? 'sem codigo'}).`
  );
  log(
    `[4/7] POST /api/v1/turns (audio invalido, bytes=${invalidPayload.length}) -> status=${invalidRes.status}, code=${invalidJson.error.code}`
  );

  // 5. POST /api/v1/turns acima de limits.maxAudioBytes (413 AUDIO_TOO_LARGE)
  const maxBytes =
    typeof limits.maxAudioBytes === 'number' && limits.maxAudioBytes > 0
      ? limits.maxAudioBytes
      : DEFAULT_MAX_AUDIO_BYTES;
  const oversizeBytes = maxBytes + 1;
  const oversizeBuffer = Buffer.alloc(oversizeBytes, 0x00);
  let tooLargeRes;
  let tooLargeJson;
  try {
    oversizeBuffer.write('RIFF', 0, 'ascii');
    oversizeBuffer.writeUInt32LE(Math.max(0, oversizeBytes - 8), 4);
    oversizeBuffer.write('WAVE', 8, 'ascii');
    const oversizeForm = new FormData();
    oversizeForm.append(
      'audio',
      new Blob([oversizeBuffer], { type: 'audio/wav' }),
      'oversize.wav'
    );
    tooLargeRes = await fetch(`${baseUrl}/api/v1/turns`, {
      method: 'POST',
      headers: authHeaders,
      body: oversizeForm
    });
    tooLargeJson = await readJsonSafe(tooLargeRes);
  } finally {
    oversizeBuffer.fill(0);
  }
  assertCondition(
    tooLargeRes.status === 413 && tooLargeJson?.error?.code === 'AUDIO_TOO_LARGE',
    `[5/7] Falha em POST /api/v1/turns (tamanho excedido): esperado 413 AUDIO_TOO_LARGE, recebido ${tooLargeRes.status} (${tooLargeJson?.error?.code ?? 'sem codigo'}).`
  );
  log(
    `[5/7] POST /api/v1/turns (bytes=${oversizeBytes}) -> status=${tooLargeRes.status}, code=${tooLargeJson.error.code}`
  );

  // 6. DELETE /api/v1/sessions/id-invalido -> 400 INVALID_SESSION_ID
  const badDelRes = await fetch(`${baseUrl}/api/v1/sessions/id-invalido`, {
    method: 'DELETE',
    headers: authHeaders
  });
  const badDelJson = await readJsonSafe(badDelRes);
  assertCondition(
    badDelRes.status === 400 && badDelJson?.error?.code === 'INVALID_SESSION_ID',
    `[6/7] Falha em DELETE /api/v1/sessions/id-invalido: esperado 400 INVALID_SESSION_ID, recebido ${badDelRes.status} (${badDelJson?.error?.code ?? 'sem codigo'}).`
  );
  log(
    `[6/7] DELETE /api/v1/sessions/id-invalido -> status=${badDelRes.status}, code=${badDelJson.error.code}`
  );

  // 7/8. Turno real (se --audio) e limpeza de sessao
  if (parsedArgs.audioPath) {
    const resolvedPath = path.resolve(parsedArgs.audioPath);
    const ext = path.extname(resolvedPath).toLowerCase();
    const mimeType = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    const inputAudio = await fs.readFile(resolvedPath);
    let outputAudioBuffer = null;

    try {
      const turnForm = new FormData();
      turnForm.append(
        'audio',
        new Blob([inputAudio], { type: mimeType }),
        path.basename(resolvedPath)
      );

      const turnRes = await fetch(`${baseUrl}/api/v1/turns`, {
        method: 'POST',
        headers: authHeaders,
        body: turnForm
      });
      const turnJson = await readJsonSafe(turnRes);
      assertCondition(
        turnRes.status === 200,
        `[7/7] Falha em POST /api/v1/turns com audio real: esperado status 200, recebido ${turnRes.status} (${turnJson?.error?.code ?? 'sem codigo'}).`
      );

      const hasSessionId =
        typeof turnJson?.sessionId === 'string' && UUID_V4_REGEX.test(turnJson.sessionId);
      const hasTranscript =
        typeof turnJson?.transcript === 'string' && turnJson.transcript.trim().length > 0;
      const hasReplyText =
        typeof turnJson?.replyText === 'string' && turnJson.replyText.trim().length > 0;
      const validAudioMeta =
        turnJson?.audio?.mimeType === 'audio/wav' &&
        turnJson?.audio?.encoding === 'base64' &&
        typeof turnJson?.audio?.data === 'string' &&
        turnJson.audio.data.length > 0;

      outputAudioBuffer = validAudioMeta
        ? Buffer.from(turnJson.audio.data, 'base64')
        : Buffer.alloc(0);
      const validWavHeader = hasRiffWaveHeader(outputAudioBuffer);
      const validAttribution = turnJson?.attribution?.tts === EXPECTED_ATTRIBUTION;
      const timingsMs = turnJson?.timingsMs;
      const validTimings =
        typeof timingsMs === 'object' &&
        timingsMs !== null &&
        typeof timingsMs.stt === 'number' &&
        typeof timingsMs.llm === 'number' &&
        typeof timingsMs.tts === 'number' &&
        typeof timingsMs.total === 'number';

      assertCondition(hasSessionId, '[7/7] Resposta sem sessionId UUID v4 valido.');
      assertCondition(hasTranscript, '[7/7] Resposta com transcript vazio.');
      assertCondition(hasReplyText, '[7/7] Resposta com replyText vazio.');
      assertCondition(validAudioMeta, '[7/7] Metadados de audio invalidos na resposta.');
      assertCondition(validWavHeader, '[7/7] Audio Base64 decodificado sem cabecalho RIFF/WAVE.');
      assertCondition(
        validAttribution,
        `[7/7] Atribuicao TTS inesperada: esperado '${EXPECTED_ATTRIBUTION}'.`
      );
      assertCondition(validTimings, '[7/7] Campo timingsMs ausente ou incompleto.');

      log(
        `[7/7] POST /api/v1/turns (audio real) -> status=${turnRes.status}, inputBytes=${inputAudio.length}, outputWavBytes=${outputAudioBuffer.length}, validSessionId=${hasSessionId}, hasTranscript=${hasTranscript}, hasReplyText=${hasReplyText}, validWavHeader=${validWavHeader}, validAttribution=${validAttribution}, timingsMs=${JSON.stringify(timingsMs)}`
      );

      const delRes = await fetch(
        `${baseUrl}/api/v1/sessions/${encodeURIComponent(turnJson.sessionId)}`,
        {
          method: 'DELETE',
          headers: authHeaders
        }
      );
      assertCondition(
        delRes.status === 204,
        `[7/7] Falha ao remover sessao apos turno real: esperado 204, recebido ${delRes.status}.`
      );
      log(`[7/7] DELETE /api/v1/sessions/<sessionId> -> status=${delRes.status}`);

      return {
        ok: true,
        skippedRealTurn: false,
        limits,
        inputBytes: inputAudio.length,
        outputWavBytes: outputAudioBuffer.length,
        timingsMs
      };
    } finally {
      inputAudio.fill(0);
      outputAudioBuffer?.fill(0);
    }
  }

  log('[7/7] Turno real de voz pulado: argumento --audio <caminho> nao foi informado.');
  const randomSessionId = crypto.randomUUID();
  const delRes = await fetch(`${baseUrl}/api/v1/sessions/${randomSessionId}`, {
    method: 'DELETE',
    headers: authHeaders
  });
  assertCondition(
    delRes.status === 204,
    `[7/7] Falha em DELETE /api/v1/sessions/<uuid-aleatorio>: esperado 204, recebido ${delRes.status}.`
  );
  log(`[7/7] DELETE /api/v1/sessions/<uuid-aleatorio> -> status=${delRes.status}`);

  return {
    ok: true,
    skippedRealTurn: true,
    limits
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  runVerifyF26().catch((err) => {
    const message = err instanceof Error ? err.message : 'Erro desconhecido na verificacao F2.6.';
    console.error(`[verify-f26] Erro: ${message}`);
    process.exitCode = 1;
  });
}
