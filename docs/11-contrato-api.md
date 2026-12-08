# Contrato da API local (`F2.1`)

**Versão do contrato:** `v1` (`2026-12-07`)  
**Decisões vinculadas:** `D-11`, `D-12`, `D-13`, `D-14`, `D-15`  
**Stack:** Node.js 22 + TypeScript + Fastify em Docker.

---

## 1. Transporte, segurança e privacidade (`RNF-02`, `RNF-03`, `RNF-09`)

- **Transporte (`D-13`):** HTTP em rede local isolada exclusivamente para desenvolvimento e testes técnicos/adultos sem dados pessoais. Uso real com crianças permanece bloqueado até habilitar TLS/HTTPS e remover a retenção de ~24 h no `M52 AI Home Server`.
- **Autenticação:** todas as rotas sob `/api/v1/*` (exceto requisições de pré-voo CORS `OPTIONS`) exigem cabeçalho `Authorization: Bearer <HIKID_API_TOKEN>`, validado em tempo constante (SHA-256 + `timingSafeEqual`).
- **CORS:** restrito às origens configuradas em `HIKID_CORS_ORIGINS` (padrão `http://localhost,capacitor://localhost,https://localhost,http://localhost:5173,http://127.0.0.1:5173`, adequado para Capacitor/localhost durante testes controlados, configurável via ambiente); origens não listadas são recusadas sem `Access-Control-Allow-Origin`.
- **Privacidade em memória e logs (`RNF-02`, `RNF-09`):**
  - Nenhum arquivo de áudio recebido ou gerado é gravado em disco pela API do HiKid (processamento apenas em `Buffer`, zerado com `.fill(0)` no bloco `finally`).
  - Sessões residem apenas em memória RAM com TTL (`30 min`), máximo de `6` turnos (`12` mensagens) por sessão e limite máximo de `20` sessões (eviction LRU).
  - Logs de requisições e erros não registram `Authorization`, `x-api-key`, áudio, transcrição, resposta nem stack traces internos.

---

## 2. Endpoints

### 2.1 `GET /health` (público)
Verifica se a API está no ar, sem expor versões internas, URLs de provedores ou estado de sessão.

- **Resposta `200 OK`:**
```json
{
  "status": "ok",
  "service": "hikid-api"
}
```

### 2.2 `GET /api/v1/auth/check` (autenticado)
Permite ao app Android validar endereço do servidor e credencial antes de iniciar gravação (`RF-01`).

- **Cabeçalho obrigatório:** `Authorization: Bearer <HIKID_API_TOKEN>`
- **Resposta `200 OK`:**
```json
{
  "status": "ok",
  "authenticated": true,
  "limits": {
    "maxAudioBytes": 1048576,
    "maxDurationMs": 10000,
    "turnTimeoutMs": 45000
  }
}
```

### 2.3 `POST /api/v1/turns` (autenticado)
Executa um turno completo de conversação (`STT M52 → LLM Ollama → TTS M52`).

- **Content-Type:** `multipart/form-data`
- **Campos:**
  - `audio` *(obrigatório, arquivo)*: formatos aceitos `.m4a`, `.wav`, `.mp4`, `.aac`, `.webm`, `.ogg`, tamanho entre `100` bytes e `1.048.576` bytes (`1 MB`), validado por extensão/MIME e magic bytes do cabeçalho binário.
  - `sessionId` *(opcional, texto)*: UUID v4 para continuar histórico em memória; se omitido, a API gera um novo UUID.
  - `durationMs` *(opcional, texto numérico)*: duração declarada em milissegundos (`300` a `10000`).
- **Resposta `200 OK` (`application/json`):**
```json
{
  "sessionId": "550e8400-e29b-41d4-a716-446655440000",
  "transcript": "Hello, I like cats.",
  "replyText": "That is great! What is your favorite cat color?",
  "audio": {
    "mimeType": "audio/wav",
    "encoding": "base64",
    "data": "<WAV_24KHZ_MONO_BASE64>"
  },
  "attribution": {
    "tts": "Kyutai pocket-tts (CC-BY-4.0)"
  },
  "timingsMs": {
    "stt": 4500,
    "llm": 620,
    "tts": 5800,
    "total": 10920
  }
}
```

### 2.4 `DELETE /api/v1/sessions/:sessionId` (autenticado)
Descarta imediatamente o histórico em memória da sessão (`RF-09`). Operação idempotente.

- **Parâmetro de rota:** `sessionId` (UUID v4 válido).
- **Resposta:** `204 No Content` (corpo vazio).

---

## 3. Erros padronizados (`pt-BR`, `D-15`)

Todas as falhas retornam JSON uniforme sem detalhes internos ou segredos:

```json
{
  "error": {
    "code": "CODIGO_DO_ERRO",
    "message": "Mensagem clara em português para o usuário."
  }
}
```

| HTTP | Código | Quando ocorre |
| --- | --- | --- |
| `400` | `INVALID_AUDIO` | Campo `audio` ausente, muito pequeno (`< 100 B`), extensão/MIME incompatível ou magic bytes inválidos. |
| `400` | `AUDIO_TOO_LONG` | `durationMs` fora do intervalo permitido (`300`–`10000` ms) ou inválido. |
| `400` | `INVALID_SESSION_ID` | `sessionId` fornecido não é um UUID v4 válido. |
| `400` | `EMPTY_TRANSCRIPT` | STT retornou texto vazio ou menor que `2` caracteres. |
| `401` | `UNAUTHORIZED` | Cabeçalho `Authorization: Bearer` ausente, malformado ou inválido. |
| `409` | `SESSION_BUSY` | Já existe um turno em processamento simultâneo para o mesmo `sessionId`. |
| `413` | `AUDIO_TOO_LARGE` | Arquivo excede `maxAudioBytes` (`1 MB`). |
| `429` | `RATE_LIMITED` | Excesso de requisições na janela configurada (`15` req/min por padrão). |
| `502` | `STT_UNAVAILABLE` | Falha ao comunicar ou processar áudio no provedor STT (`M52`). |
| `502` | `LLM_UNAVAILABLE` | Falha ao comunicar ou gerar resposta no provedor LLM (`Ollama`). |
| `502` | `TTS_UNAVAILABLE` | Falha ao comunicar ou sintetizar áudio no provedor TTS (`M52`). |
| `504` | `UPSTREAM_TIMEOUT` | O turno excedeu `turnTimeoutMs` (`45.000 ms`). |
| `500` | `INTERNAL_ERROR` | Erro interno inesperado sem exposição de detalhes. |
