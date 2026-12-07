# Arquitetura inicial

## Fluxo proposto

`Android (captura) → API local → ASR → LLM → TTS → API → Android (texto e áudio)`

Para a V1, preferir um turno completo por requisição em vez de streaming, se os testes confirmarem que a experiência é aceitável. O contexto da conversa deve ser limitado à sessão; sua localização e descarte serão definidos no desenho da API.

## Componentes candidatos

| Componente | Direção inicial | Situação |
| --- | --- | --- |
| Aplicativo | React reaproveitado quando possível, empacotado com Capacitor. | Proposta, ainda sem prova no aparelho. |
| Servidor | API local do HiKid em Node.js + TypeScript (Fastify) empacotada em Docker Compose no Windows/WSL2 (portável para Linux), consumindo STT/TTS do M52 (`D-12`, `D-14`). | Implementada em `server/` (`GET /health`, `/api/v1/auth/check`, `POST /api/v1/turns`, `DELETE /api/v1/sessions/:sessionId`); contrato em `11-contrato-api.md`; testada com mocks e container Docker endurecido (`262 MB`). |
| ASR e TTS | `M52 AI Home Server` (rotas assíncronas `/api/v1/stt/*` e `/api/v1/tts/*`), mantendo alternativas Linux como fallback documental. | Validados na Fase 1 (`10-relatorio-viabilidade-fase1.md`): STT `whisper.cpp` (`tiny-q5_1` `~4,8–5,2 s` e `base-q5_1` `~7,1–8,2 s`, aceita M4A e WAV 16 kHz) e TTS `pocket-tts` (voz `alba`, WAV `24 kHz` mono, `~6,0–6,4 s`, `CC-BY-4.0`). **Alerta `RNF-02`:** retém jobs/arquivos por ~24 h (`DELETE` retorna `409`). |
| LLM | Ollama em Docker junto à API do HiKid (`D-11`), separado do M52. | Validado na Fase 1 (`10-relatorio-viabilidade-fase1.md`): **`qwen2.5:1.5b`** (`Apache-2.0`) aprovado em CPU-only (`~0,53–0,74 s` warm, `1,25 GiB` RAM, cumpriu `RNF-04` sem emojis); `qwen3:0.6b` descartado por emojis e falha em `RNF-04`. |

Não copiar a arquitetura Electron, os caminhos `localhost` ou os comandos de macOS literalmente para o servidor Android/Linux.

## Limites de segurança

- A rede local não é automaticamente segura; autenticação não cifra áudio ou token. Escolher transporte protegido ou um ambiente de teste isolado e confiável antes de enviar dados reais.
- Publicar somente a API necessária; serviços internos de modelos não devem ficar acessíveis diretamente por padrão. Evitar publicar portas na internet.
- Não gravar segredos em imagens, código, exemplos ou logs. Evitar conteúdo pessoal e implementar limpeza de dados temporários.
- Sem recursos de segurança infantil verificados, o protótipo não deve ser apresentado como produto seguro para crianças.
- Ao integrar provedores assíncronos baseados em jobs e arquivos (como o `M52 AI Home Server`), verificar explicitamente a retenção e exclusão de áudios, transcrições e artefatos temporários (`RNF-02`), bem como o transporte HTTP/HTTPS e a exposição de `/docs` e `/openapi.json` na rede local (`RNF-03`).

## Decisões abertas

1. Mitigação da retenção de ~24 h no M52 (`RNF-02`) e TLS/HTTPS (`RNF-03`) antes de qualquer uso real com crianças (`D-13`).
2. Definição de atribuição `CC-BY-4.0` (`pocket-tts`) na interface do aplicativo (`D-12`) e revisão de licenças do original na Fase 3.
3. Formato de áudio e limites da API já fechados (`11-contrato-api.md`, `D-12`): `.m4a`/`.wav` até `10 s` / `1 MB` na entrada; `.wav` `24 kHz` mono na saída; timeout `45 s`.
4. Contrato e autenticação Bearer da API local definidos (`11-contrato-api.md`); falta teste real em rede a partir de outro dispositivo (`F2.6`).
5. Versão mínima Android, método de captura e persistência segura da credencial.
6. Retenção e limpeza do contexto de sessão, inclusive em erros e reinicialização.

Cada decisão deve registrar opções, recomendação, evidência e aprovação quando necessária em `06-estado-e-decisoes.md`.
