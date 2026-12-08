# Operação do servidor local (`F2.5` / `F2.6`)

Este guia descreve como configurar, subir e validar a API do HiKid Android com Docker Compose (`D-11`–`D-15`).

> [!WARNING]
> **Limites de segurança e privacidade (`D-13`):**
> - Esta configuração usa HTTP na rede local exclusivamente para **desenvolvimento e testes técnicos/adultos sem dados pessoais** (`RNF-03`).
> - O `M52 AI Home Server` retém áudios e textos de jobs concluídos por ~24 horas (`RNF-02`). **Não use com crianças reais** até habilitar exclusão/TTL mínimo no M52 e transporte TLS/HTTPS.
> - **Rotacione a `x-api-key` do M52** antes de gravar seu `.env`.

---

## 1. Pré-requisitos

- Docker Desktop (Windows/WSL2) ou Docker Engine + Compose (Linux) em execução.
- `M52 AI Home Server` acessível na rede local pela máquina que hospeda o Docker.
- Porta `8080` liberada apenas na rede local confiável (nunca expor ao roteador/internet).

---

## 2. Configurar segredos fora do repositório

Na raiz do projeto (`hi-kid-android/`), copie `.env.example` para `.env` (o `.gitignore` bloqueia o `.env`):

```powershell
Copy-Item .env.example .env
```

Edite `.env` preenchendo:
1. `HIKID_API_TOKEN`: gere um token aleatório com pelo menos 16 caracteres (ex.: no PowerShell `[Convert]::ToBase64String((1..24 | ForEach-Object { Get-Random -Maximum 256 }))` ou `openssl rand -hex 24`).
2. `M52_BASE_URL`: endereço HTTP local do M52 (ex.: `http://<IP_DO_M52>:8000`).
3. `M52_API_KEY`: nova `x-api-key` **rotacionada** do M52.

---

## 3. Subir os containers e baixar o modelo LLM

Na raiz do projeto:

```powershell
docker compose up -d --build
```

Na primeira execução (ou quando o volume `ollama_models` ainda estiver vazio), baixe o modelo aprovado (`qwen2.5:1.5b`, `~940 MB`) dentro do container isolado `ollama`:

```powershell
docker compose exec ollama ollama pull qwen2.5:1.5b
```

*(Nota: o serviço `ollama` fica apenas na rede interna `hikid-internal`, sem portas publicadas no host.)*

---

## 4. Verificação local básica

1. **Saúde (público):**
```powershell
Invoke-RestMethod http://127.0.0.1:8080/health
```
Esperado: `{ status: "ok", service: "hikid-api" }`.

2. **Autenticação (`401` sem token e `200` com Bearer):**
```powershell
$token = Read-Host 'HIKID_API_TOKEN' -AsSecureString
$plain = [System.Net.NetworkCredential]::new('', $token).Password
try {
  Invoke-RestMethod -Uri http://127.0.0.1:8080/api/v1/auth/check -Headers @{ Authorization = "Bearer $plain" }
} finally {
  $plain = $null
}
```

---

## 5. Validação em outro dispositivo da rede (`F2.6`)

A partir de outro computador ou celular autorizado na mesma rede local (substituindo `<IP_DO_HOST_DOCKER>` e usando um áudio de teste sem dados pessoais):

### 5.1 Verificação automatizada (`verify:f26`)

No diretório `server/` de outro dispositivo com Node.js 22+ na mesma LAN, configure apenas variáveis de ambiente em memória (sem gravar segredos em disco):

**PowerShell (sem áudio real — valida contrato, auth, limites e códigos de erro):**
```powershell
$env:HIKID_API_URL = "http://<IP_DO_HOST_DOCKER>:8080"
$token = Read-Host 'HIKID_API_TOKEN' -AsSecureString
$env:HIKID_API_TOKEN = [System.Net.NetworkCredential]::new('', $token).Password
try {
  Set-Location server
  npm run verify:f26
} finally {
  Remove-Item Env:HIKID_API_TOKEN -ErrorAction SilentlyContinue
}
```

**PowerShell / Bash (com áudio real `.m4a` ou `.wav` sem dados pessoais — valida também turno completo e limpeza):**
```bash
export HIKID_API_URL="http://<IP_DO_HOST_DOCKER>:8080"
read -rsp "HIKID_API_TOKEN: " HIKID_API_TOKEN; echo
export HIKID_API_TOKEN
cd server && npm run verify:f26 -- --audio /caminho/para/teste_ingles.wav
unset HIKID_API_TOKEN
```

*(O script `verify:f26` nunca imprime `HIKID_API_TOKEN`, `transcript` nem `replyText`; registra apenas status HTTP, códigos de erro, tamanhos em bytes, booleanos de validação e `timingsMs`.)*

### 5.2 Verificação manual equivalente (`curl`)

```bash
# 1. Validar autenticacao
curl -fsS -H "Authorization: Bearer $HIKID_API_TOKEN" \
  http://<IP_DO_HOST_DOCKER>:8080/api/v1/auth/check

# 2. Enviar turno de voz (arquivo .m4a ou .wav ate 10s / 1MB)
curl -fsS -X POST http://<IP_DO_HOST_DOCKER>:8080/api/v1/turns \
  -H "Authorization: Bearer $HIKID_API_TOKEN" \
  -F "audio=@teste_ingles.m4a" \
  -F "durationMs=3000"

# 3. Limpar sessao em memoria (usar sessionId retornado acima)
curl -i -X DELETE \
  -H "Authorization: Bearer $HIKID_API_TOKEN" \
  http://<IP_DO_HOST_DOCKER>:8080/api/v1/sessions/<SESSION_ID>
```

Confirme também:
- Resposta `200` com `transcript`, `replyText` em inglês sem emojis, `audio.data` em Base64 (`audio/wav`) e `attribution.tts`.
- Cenário de erro: enviar requisição sem token retorna `401`; enviar arquivo de texto como áudio retorna `400 INVALID_AUDIO`.
- Logs (`docker compose logs hikid-api --tail 50`) não exibem tokens, chaves, transcrições nem respostas.

### 5.3 Checklist de conectividade LAN e Firewall do Windows (porta `8080`)

- [ ] Confirmar que o perfil da rede Wi-Fi/Ethernet no host Windows está configurado como **Rede Privada** (nunca Público).
- [ ] Liberar entrada TCP `8080` no Firewall do Windows Defender **apenas no perfil Privado** (PowerShell como Administrador):
  ```powershell
  New-NetFirewallRule -DisplayName "HiKid API LAN (TCP 8080)" -Direction Inbound -LocalPort 8080 -Protocol TCP -Action Allow -Profile Private
  ```
- [ ] Garantir que **não** há regra de entrada liberada no perfil **Público** nem encaminhamento de porta (port forwarding/NAT) no roteador para a internet.
- [ ] Confirmar acesso básico a partir do segundo dispositivo na rede local (`GET http://<IP_DO_HOST_DOCKER>:8080/health` retorna `200`) antes de executar `npm run verify:f26`.

---

## 6. Encerramento e diagnóstico

- **Parar serviços:** `docker compose down` (preserva o volume `ollama_models`).
- **Erro `502 LLM_UNAVAILABLE`:** verifique se `qwen2.5:1.5b` foi baixado (`docker compose exec ollama ollama list`).
- **Erro `502 STT_UNAVAILABLE` / `TTS_UNAVAILABLE`:** verifique se o `M52 AI Home Server` está acessível a partir do host e se `M52_API_KEY` no `.env` está atualizada.
