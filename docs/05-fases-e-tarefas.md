# Fases, objetivos e tarefas

Status: `[ ]` não iniciada, `[~]` em andamento, `[x]` concluída, `[!]` bloqueada. Cada tarefa deve ter uma evidência antes de ser concluída. As fases são sequenciais; voltar à anterior quando um teste revelar impedimento.

## Fase 0 — Base e definição

**Objetivo:** registrar o escopo, as referências e a forma de trabalho.

**Início:** pedido de um projeto Android separado. **Fim:** documentação inicial existente e decisões fundamentais registradas; detalhes técnicos permanecem abertos.

- [x] F0.1 Definir objetivo da V1 e limites — evidência: `01-visao-e-escopo.md` e decisão D-01.
- [x] F0.2 Levantar pontos relevantes do original — evidência: `02-referencias.md`.
- [x] F0.3 Registrar requisitos e arquitetura candidata — evidência: `03-requisitos.md` e `04-arquitetura.md`.
- [x] F0.4 Definir fases, tarefas e orientações para agentes — evidência: este documento, `AGENTS.md` e `.opencode/`.

**Aceite da fase:** documentação inicial criada, revisão do usuário ainda pode gerar ajustes. Nenhuma implementação é alegada.

## Fase 1 — Viabilidade do servidor

**Objetivo:** descobrir um conjunto local ASR + LLM + TTS executável no servidor real.

**Início:** acesso autorizado às informações do servidor. **Fim:** demonstração técnica e relatório de escolhas ou bloqueio explícito.

- [x] F1.1 Levantar Linux, arquitetura, RAM, CPU, GPU, espaço, Docker/Compose e alvo Android. Evidência: inventário Windows/Docker/WSL2 (confirmado como host V1 da API+LLM em `D-12`), recursos/catálogos do `M52 AI Home Server` (`arm64`) e diretriz Android (`D-09`) em `07-inventario-servidor.md` (2026-12-07).
- [x] F1.2 Verificar licenças e compatibilidade Linux dos componentes originais e registrar alternativas. Evidência: auditoria somente leitura do original e matriz de compatibilidade, licenças e pendências em `09-viabilidade-e-licencas.md` e `02-referencias.md` (2026-12-07).
- [x] F1.3 Executar teste isolado de transcrição com áudio de teste autorizado. Evidência: `tiny-q5_1` e `base-q5_1` no M52 com WAV 16 kHz e M4A/AAC sintéticos (6 ensaios, `4,8–8,2 s`, `126–193 MiB` RSS) e achado `RNF-02` em `10-relatorio-viabilidade-fase1.md` (2026-12-07).
- [x] F1.4 Executar teste isolado de resposta curta em inglês. Evidência: benchmark em Docker CPU-only (`ollama/ollama`, WSL2 `2,84 GiB`) comparando `qwen3:0.6b` vs `qwen2.5:1.5b` em saudação, gramática e limite infantil `RNF-04` em `10-relatorio-viabilidade-fase1.md` (2026-12-07).
- [x] F1.5 Executar teste isolado de síntese de voz. Evidência: `pocket-tts` (voz `alba`, `en`, WAV `24 kHz` mono validado com `ffprobe`, `~6,0–6,4 s`, `~432 MiB` RSS) e verificação de retenção/DELETE em `10-relatorio-viabilidade-fase1.md` (2026-12-07).
- [x] F1.6 Medir fluxo encadeado, espaço e latência; recomendar modelos e limites. Evidência: 3 rodadas (`~10,9–13,9 s` total) em `10-relatorio-viabilidade-fase1.md` e aprovação de modelos, limites e política `D-12`/`D-13` pelo usuário em 2026-12-07.

**Aceite:** os três passos funcionam no hardware escolhido com dados de teste, as dependências são reproduzíveis e limitações/licenças são registradas. Se não forem viáveis, propor opções ao usuário; não avançar como se estivessem prontas.

## Fase 2 — API local

**Objetivo:** disponibilizar um turno de conversa pela rede de forma reproduzível e limitada.

**Início:** fase 1 aceita e opções de proteção aprovadas. **Fim:** API funcional e testada sem aplicativo Android.

- [x] F2.1 Definir contrato de áudio, resposta, erros, sessão e limites; registrar opção de transporte e autenticação. Evidência: `11-contrato-api.md` e decisões `D-12`–`D-15` (2026-12-07).
- [x] F2.2 Criar estrutura mínima do servidor e verificação de saúde sem divulgar dados sensíveis. Evidência: `server/` (TypeScript + Fastify), `GET /health` e smoke test HTTP em container (2026-12-07).
- [x] F2.3 Integrar ASR, LLM e TTS escolhidos e testes com provedores simulados. Evidência: `M52Client`, `OllamaClient`, `ConversationService` e 12 testes Vitest aprovados em `server/test/` (2026-12-07).
- [x] F2.4 Implementar autenticação, validação, limites, timeouts e limpeza de temporários inclusive em falhas. Evidência: Bearer SHA-256/`timingSafeEqual`, magic bytes, limite `1 MB`/`10 s`, timeout `45 s`, rate limit, trava `409`, `.fill(0)` e auditoria de logs sem vazamento (testados em Vitest e container `read-only`).
- [x] F2.5 Preparar Compose com serviços internos isolados e configuração de segredos fora do repositório. Evidência: `docker-compose.yml`, `server/Dockerfile` (`262 MB`), `.env.example`, `.gitignore`, `12-operacao-servidor.md`, `docker compose config -q` e `docker compose build` aprovados (2026-12-07).
- [~] F2.6 Testar um turno real e cenários de erro a partir de outro dispositivo autorizado; documentar execução. Endurecimento de CORS/provedores e script sanitizado `server/scripts/verify-f26.mjs` (`npm run verify:f26`, `20/20` testes Vitest) integrados na `main`, além do roteiro em `12-operacao-servidor.md`; aguardando o usuário criar `.env` com a chave do M52 rotacionada, subir `docker compose up -d --build` e executar a validação em outro dispositivo da rede local.

**Aceite:** turno de teste funciona pela API, falhas previstas são verificadas, configuração é reproduzível e limitações de segurança são explícitas.

## Fase 3 — Android mínimo

**Objetivo:** conectar uma interface utilizável à API local.

**Início:** contrato da API e ambiente Android disponíveis. **Fim:** APK de teste funcional no aparelho de referência.

- [x] F3.1 Preparar projeto React/Capacitor mínimo, preservando a independência do original. Evidência: `app/` original (React `18.3.1`, Vite `6.4.6`, TypeScript `5.9.3`, Capacitor `7.6.11`), plataforma `app/android/` com `minSdkVersion = 23` observado em `app/android/variables.gradle`, `AndroidManifest.xml` (`INTERNET`, `RECORD_AUDIO`) e `network_security_config.xml` (`D-13`), validados na `main` com `npm run build` e `npx cap sync android` (`13-app-android.md`).
- [x] F3.2 Definir e implementar uma camada de acesso à API e configuração do servidor. Evidência: `app/src/services/apiClient.ts` (`checkHealth`, `checkAuth`, `sendTurn`, `deleteSession`, timeout `45 s`), `app/src/services/settingsStorage.ts` (`@capacitor/preferences` / `localStorage`) e modal de configurações (`RF-01`), validados por `apiClient.test.ts` (`9/9`) e `settingsStorage.test.ts` (`3/3`).
- [x] F3.3 Implementar permissão do microfone e gravação ao pressionar, com testes de negação, cancelamento, interrupção e liberação do microfone. Evidência: `app/src/services/audioRecorder.ts` (`getUserMedia` + `MediaRecorder`, `MODIFY_AUDIO_SETTINGS` em `AndroidManifest.xml`, tratamento `prompt` no WebView Capacitor, guarda `< 300 ms`, teto `10 s`, liberação `track.stop()` em `pointercancel`/`blur`/`visibilitychange`/`pagehide`/desmontagem sem envio), validada por `audioRecorder.test.ts` (`6/6`).
- [x] F3.4 Integrar envio, estados, transcrição, resposta e reprodução do áudio. Evidência: máquina de estados explícita (`unconfigured`, `idle`, `recording`, `processing`, `speaking`, `error`), `app/src/services/audioPlayer.ts` (decodificação WAV Base64 e `URL.revokeObjectURL`) e botão "Nova conversa" (`DELETE /api/v1/sessions/:sessionId`) em `app/src/App.tsx`, validados por `audioPlayer.test.ts` (`3/3`) e `App.test.tsx` (`3/3`).
- [x] F3.5 Adaptar interface e tratamento de falhas para tela e toque; analisar atribuições de recursos copiados. Evidência: layout mobile-first em `pt-BR` com alvo de toque amplo (`132px` × `132px`, `touch-action: none`, `aria-live="polite"`), zero cópia de código/assets do original, aviso `D-13` e atribuição `Voz: Kyutai pocket-tts (CC-BY-4.0)` documentados em `13-app-android.md` e testados em `App.test.tsx`.
- [~] F3.6 Gerar APK e executar um turno em aparelho real. Evidência parcial: JDK 21 (`21.0.13.1+2`) e Android SDK (`platform-tools 37.0.3`, `android-35`, `build-tools 35.0.0`) instalados em `D:\dev\tools`; `.\gradlew.bat assembleDebug --no-daemon` gerou `app/android/app/build/outputs/apk/debug/app-debug.apk` (`4,00 MB`, SHA-256 `b3dc8086...`, `minSdkVersion=23`, `targetSdkVersion=35`, `INTERNET` + `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` validados via `aapt2`); APK reinstalado no `SM-M526B` (Android 13) com UI `Pronto` / `Microfone sob permissão` verificada. Pendente liberar Firewall do Windows e executar turno real de voz no aparelho conectado à API da `F2.6`.

**Aceite:** APK instalado realiza um turno de voz e apresenta erros compreensíveis quando servidor ou permissão falham.

## Fase 4 — Validação integrada e entrega

**Objetivo:** entregar V1 de teste documentada e reproduzível.

**Início:** fase 3 aceita. **Fim:** critérios da V1 verificados, evidências registradas e limitações comunicadas.

- [ ] F4.1 Validar RF/RNF aplicáveis em aparelho e servidor reais; registrar resultados e pendências.
- [ ] F4.2 Verificar limpeza de áudio, logs, segredos, limites e rede em sucesso e falhas.
- [ ] F4.3 Registrar tempos medidos, versões e instruções de instalação e diagnóstico.
- [ ] F4.4 Entregar APK de teste e lista de limitações, inclusive privacidade infantil e direitos de terceiros.

**Aceite:** fluxo de `01-visao-e-escopo.md` reproduzido, resultados disponíveis e usuário informado sobre limites. Publicação em loja exige planejamento próprio.
