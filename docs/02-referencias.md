# Referências e levantamento do original

## Projeto de referência

- Caminho observado: `C:\Users\Edalicio\orca\workspaces\hi-kid\periwinkle`
- Repositório indicado pelo projeto: <https://github.com/xiaochong/hi-kid>
- Commit observado: `e3c78992743cd4d2934fa6bad59c12ca5ac7a325`. Alterações locais posteriores podem existir; confirme o estado antes de comparar.
- Este caminho é específico desta máquina. O original deve ser consultado em modo de leitura; não há sincronização automática.

## O que foi observado

| Referência no original | Observação | Impacto para Android/Linux |
| --- | --- | --- |
| `README.md`, seção Architecture | Pipeline descrito: SoX, ASR local, LLM e TTS local. O README diz macOS e funcionamento offline. | Reaproveitar a ideia, mas validar cada componente em Linux. |
| `INSTALL.md` | Instruções de instalação para macOS, Ollama e modelo padrão `qwen3:0.6b`; menciona `mlx.metallib`. | Não assumir que binários ou modelos descritos funcionem em Linux; avaliar CPU/GPU e licenças. |
| `src/main/services/servers.ts` | Inicia executáveis ASR e TTS com `child_process` e inclui caminhos de macOS. | Processo Electron e inicialização não são transportáveis diretamente. |
| `src/main/services/recorder.ts` | Gravação e conversão invocam ferramentas SoX locais (`16 kHz` 16-bit, `MAX_RECORD_SECONDS = 10`, `MIN_VALID_RMS = 0.001`). | Substituir captura/reprodução por APIs adequadas ao Android; reaproveitar limites de áudio como referência inicial. |
| `src/preload/index.ts` e `src/main/ipc/channels.ts` | `window.api` liga renderer e processo principal por IPC Electron; descarta gravações `< 0,3 s`, extrai texto de `<asr_text>` e aplica timeout de `15 s` ao LLM. | Criar uma fronteira própria para Android/API; não supor que `window.api` exista. |
| `src/renderer/src/hooks/useConversation.ts` | A interface acompanha estados, transcrição, texto gerado e áudio; há modo pressionar e VAD. | Reaproveitar a experiência essencial; VAD fica fora da V1. |
| `src/main/services/config.ts` | Prompt de parceiro de conversação (1–3 frases, sem emojis) e modelo configurável (`qwen3:0.6b` em `http://localhost:11434/v1`). | Usar como referência funcional, reforçando adequação e segurança infantil (`RNF-04`). |
| `src/renderer/src/` | Interface React, componentes e recursos visuais. | Analisar reaproveitamento e responsividade por componente após validar licença. |
| `scripts/install-dependencies.sh` e `src/main/services/releases.ts` | Exigem `Darwin` + `arm64`, instalam `sox` e `espeak-ng` via Homebrew, baixam binários macOS (`kitten_tts_rs v0.2.2`, `qwen3_asr_rs v0.2.0` com `mlx.metallib`) e `Qwen/Qwen3-ASR-0.6B` (~`1,75 GB`). | Binários ASR/TTS do original não são compatíveis com Linux/Docker; usar alternativas Linux (`09-viabilidade-e-licencas.md`). |
| `src/main/services/agent.ts` e `src/main/services/playback.ts` | Orquestram LLM via `@mariozechner/pi-agent-core` / `pi-ai` (`thinkingLevel: 'off'`, `tools: []`) e reproduzem TTS PCM `24 kHz` mono via SSE + `play` (SoX). | Na API da V1, chamar o LLM por HTTP direto (sem `pi-agent-core`) mantendo o raciocínio desativado quando aplicável (`09-viabilidade-e-licencas.md`). |
| `package.json` | Lista dependências Electron, `@mariozechner/pi-agent-core`, `@mariozechner/pi-ai` e `animal-island-ui ^0.1.0`. | Avaliar licenças e evitar acoplamento a Electron na migração para Android/API. |

## Licença e atribuição: pendência

O arquivo `LICENSE` do original contém o texto MIT e exige preservação do aviso de direitos autorais e da licença. O `README.md` também inclui uma ressalva contra uso comercial, além de mencionar uma biblioteca visual de terceiros. Essas informações podem ser conflitantes ou exigir análise de licenças separadas. **Não concluir que há permissão para qualquer tipo de uso.** Antes de copiar ou distribuir código, modelos, fontes ou imagens, verificar arquivos de licença efetivos e direitos dos componentes e registrar a conclusão.

## Documentação externa útil

- [Android: permissões de tempo de execução](https://developer.android.com/training/permissions/requesting)
- [Android: gravação de áudio](https://developer.android.com/media/platform/mediarecorder)
- [Capacitor: documentação](https://capacitorjs.com/docs)
- [Docker Compose](https://docs.docker.com/compose/)
- [Ollama: documentação](https://docs.ollama.com/)

Referências não comprovam compatibilidade do projeto; verificar versões e comportamento durante a implementação.
