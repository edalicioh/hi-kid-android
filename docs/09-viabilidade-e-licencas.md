# Viabilidade, compatibilidade Linux/Docker e licenças (F1.2)

**Data:** `2026-12-07`  
**Referência auditada (somente leitura):** `C:\Users\Edalicio\orca\workspaces\hi-kid\periwinkle` (commit `e3c78992743cd4d2934fa6bad59c12ca5ac7a325`)  
**Escopo:** análise técnica e documental para `F1.2`. Esta revisão não substitui parecer jurídico nem os testes práticos de latência, qualidade e limpeza (`F1.3`–`F1.6`).

---

## 1. Componentes do HiKid original e compatibilidade Linux/Docker

| Componente no original | Evidência no código original | Compatibilidade Linux / Docker | Licença observada e observações |
| --- | --- | --- | --- |
| **ASR** (`qwen3_asr_rs v0.2.0` + `Qwen/Qwen3-ASR-0.6B`) | `scripts/install-dependencies.sh` (L17–25, L86–131); `src/main/services/releases.ts` (L35–47, L76–95) | **Incompatível diretamente.** O script exige `Darwin` + `arm64`; o pacote baixa `asr-server` de macOS, `mlx.metallib` (Apple Metal/MLX) e `model.safetensors` (`1.876.091.704 B`, ~`1,75 GB`). | Repositório `second-state/qwen3_asr_rs` sob **`Apache-2.0`** (pesos do ASR não avaliados para adoção por já haver alternativa Linux/M52). |
| **TTS** (`kitten_tts_rs v0.2.2` + `kitten-tts-micro` + `espeak-ng`) | `scripts/install-dependencies.sh` (L42–83); `src/main/services/releases.ts` (L50–74); `src/main/services/playback.ts` (L6–37) | **Binário incompatível diretamente.** Baixa `kitten-tts-aarch64-macos.tar.gz` (~`18 MB`), `kitten-tts-models.tar.gz` (~`166 MB`) e `espeak-ng` via Homebrew; transmite PCM `24000 Hz` 16-bit mono via SSE (`/v1/audio/speech`). Compilação Linux não testada. | Repositório `second-state/kitten_tts_rs` sob **`Apache-2.0`**; dependência externa `espeak-ng` sob **`GPL-3.0-or-later`**. |
| **LLM** (`Ollama` + `qwen3:0.6b`) | `INSTALL.md` (L34–46); `src/main/services/config.ts` (L8–38); `src/main/services/agent.ts` (L168–216); `src/main/ipc/channels.ts` (L68) | **Compatível com Linux/Docker.** Usa API OpenAI-compatível (`http://localhost:11434/v1`), `thinkingLevel: 'off'` (evita tags/raciocínio longo `<think>`), `tools: []` e timeout de `15 s` (`LLM_TIMEOUT_MS = 15000`). | Runtime `ollama/ollama` sob **`MIT`**; modelo `Qwen/Qwen3-0.6B` sob **`Apache-2.0`**. |
| **Áudio e orquestração desktop** (`SoX`, Electron IPC, `@mariozechner/pi-agent-core` / `pi-ai`) | `src/main/services/recorder.ts` (L8–9, L56–76); `src/main/ipc/channels.ts` (L476–541); `package.json` (L28–35) | **Não transportáveis diretamente.** Acoplados a Electron, processos filhos e binários SoX. Reaproveitar apenas parâmetros de referência (áudio 16 kHz 16-bit, `MAX_RECORD_SECONDS = 10`, `MIN_VALID_RMS = 0.001`, descarte `< 0,3 s`, sem emojis). Na V1, a API pode chamar Ollama via HTTP direto sem `pi-agent-core`. | `electron` e pacotes de orquestração desktop não serão usados no servidor nem no app Capacitor. |
| **Projeto e UI** (`hi-kid`, `animal-island-ui`) | `LICENSE` (L1–21); `README.md` (L129–136); `package.json` (L33: `animal-island-ui ^0.1.0`) | Interface React serve de referência visual/funcional para a Fase 3. | **Pendência jurídica mantida:** `LICENSE` traz texto `MIT` (`Copyright (c) 2026 MarkBun Contributors`), mas `README.md` inclui ressalva proibindo uso comercial e menciona `animal-island-ui`. Não copiar código ou assets visuais antes de revisar licenças na Fase 3. |

---

## 2. Conjunto candidato para a V1 (`D-10` e `D-11`) e alternativas

Seguindo `D-10` e `D-11`, a direção candidata separa a inferência já disponível no `M52 AI Home Server` (STT e TTS) da camada de orquestração e LLM em Docker:

### 2.1 STT (Reconhecimento de fala)
- **Principal (`M52 AI Home Server`):** `whisper.cpp` `1.9.6` (`ggml-org/whisper.cpp`), modelos `tiny-q5_1` (`30,7 MiB` / ~`245 MiB` pico RSS) e `base-q5_1` (`56,9 MiB` / ~`193 MiB` pico RSS), suporte a `en`, licença **`MIT`**, carregamento sob demanda (`unloaded_on_demand`).
- **Fallback em Docker Linux:** `whisper.cpp` (`MIT`) ou `SYSTRAN/faster-whisper` (`MIT`), caso os testes `F1.3`/`F1.6` no M52 apresentem latência alta, baixa precisão com fala infantil ou problema de retenção de arquivos (`RNF-02`).

### 2.2 TTS (Síntese de voz)
- **Principal (`M52 AI Home Server`):** `pocket-tts` `3.3.0` (provedor `kyutai`), `430,1 MiB` em disco (~`468 MiB` pico RSS em requisição de 1000 caracteres), voz inglesa `alba`, saída `wav`, licença **`CC-BY-4.0`**.
  - **Restrição da licença:** `CC-BY-4.0` exige **atribuição explícita** ao autor/modelo caso mantido na entrega (registrar no app/documentação).
- **Fallback em Docker Linux:** `Piper` — com atenção às licenças distintas: versões históricas em `rhasspy/piper` são **`MIT`**, mas o desenvolvimento ativo (`piper1-gpl`) passou para **`GPL-3.0`**, e cada voz em `piper-voices` possui licença própria. Avaliar apenas se o `pocket-tts` falhar em inteligibilidade infantil, latência ou limpeza de jobs/arquivos (`RNF-02`).

### 2.3 LLM (Container Docker junto à API do HiKid — `D-11`)
- **Runtime:** `ollama/ollama` (licença **`MIT`**, compatível com Docker em `x86_64` e `arm64`, chamada HTTP direta pela API da V1 sem `@mariozechner/pi-agent-core`).
- **Candidatos leves recomendados para benchmark isolado na `F1.4`:**
  1. **`qwen3:0.6b`** (`Qwen/Qwen3-0.6B`, **`Apache-2.0`**): menor pegada de memória/CPU e padrão do original; **obrigatório testar com `think: false`** para desabilitar raciocínio longo e tags `<think>` antes do TTS.
  2. **`qwen2.5:1.5b`** (`Qwen/Qwen2.5-1.5B-Instruct`, **`Apache-2.0`**): candidato prioritário caso o `0.6b` falhe em seguir instruções de correção gentil e naturalidade em inglês, mantendo porte compacto.
  3. **Alternativas secundárias (se necessário na `F1.4`):** `qwen3:1.7b` (`Qwen/Qwen3-1.7B`, **`Apache-2.0`**, com `think: false`) ou `smollm2:1.7b` (`HuggingFaceTB/SmolLM2-1.7B-Instruct`, **`Apache-2.0`**).

---

## 3. Prompt de conversação e segurança infantil (`RNF-04`)

O prompt base em `src/main/services/config.ts` (L8–18) traz boas diretrizes operacionais para conversa por voz:
- responder sempre em inglês;
- manter respostas curtas (`1-3` frases);
- tom encorajador, correção gramatical gentil, pergunta de acompanhamento e adaptação para vocabulário simples;
- proibição estrita de emojis (importante para evitar ruído na leitura pelo TTS).

**Lacuna observada para o HiKid Android:** o prompt original **não** explicita restrições de segurança infantil (recusa de temas impróprios para crianças e não solicitação de dados pessoais como nome completo, idade, escola ou endereço). Na V1, o prompt da API do HiKid deverá incluir essas salvaguardas e limites explícitos — lembrando que proteções de prompt não substituem supervisão de responsável nem validação jurídica/privacidade antes de uso real (`RNF-04`).

---

## 4. Pendências abertas após `F1.2`

1. **Testes práticos não realizados:** `F1.3` (STT no M52), `F1.4` (LLM via Ollama em Docker), `F1.5` (TTS `alba` no M52) e `F1.6` (fluxo encadeado completo e limites).
2. **Privacidade e retenção no M52 (`RNF-02`):** verificar se jobs e arquivos enviados/gerados em `/api/v1/stt/*`, `/api/v1/tts/*` e `/api/v1/files/*` são removidos via `DELETE /api/v1/jobs/{job_id}` ou permanecem em disco/logs.
3. **Hospedagem e recursos (`D-08` / `D-11`):** definir e inventariar o host Docker definitivo da API + LLM para fechar `F1.1`; durante a prototipagem no Windows, monitorar RAM (`4,11 GB` livres na coleta inicial) e espaço em `C:` (`51,6 GB` livres).
4. **Licenças e atribuição antes da Fase 3 / distribuição:** incluir atribuição `CC-BY-4.0` se `pocket-tts` permanecer como TTS principal e resolver a ambiguidade MIT vs. ressalva não-comercial do projeto original antes de copiar qualquer código ou asset visual.
