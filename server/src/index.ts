import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { M52Client } from './providers/m52Client.js';
import { OllamaClient } from './providers/ollamaClient.js';

async function main(): Promise<void> {
  const config = loadConfig();

  const m52Client = new M52Client({
    baseUrl: config.m52BaseUrl,
    apiKey: config.m52ApiKey,
    sttModel: config.m52SttModel,
    ttsModel: config.m52TtsModel,
    ttsVoice: config.m52TtsVoice,
    pollIntervalMs: config.m52PollIntervalMs
  });

  const ollamaClient = new OllamaClient({
    baseUrl: config.ollamaBaseUrl,
    model: config.ollamaModel,
    keepAlive: config.ollamaKeepAlive
  });

  const app = buildApp({
    config,
    providers: {
      stt: m52Client,
      llm: ollamaClient,
      tts: m52Client
    }
  });

  const shutdown = async (): Promise<void> => {
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ port: config.port, host: config.host });
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : 'Erro desconhecido na inicializacao.';
  console.error(`[hikid-api] Falha ao iniciar: ${message}`);
  process.exit(1);
});
