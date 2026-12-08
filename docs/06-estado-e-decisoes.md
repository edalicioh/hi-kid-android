# Estado e decisões

## Estado atual

- **Fase 0:** concluída (`F0.1`–`F0.4`).
- **Fase 1:** concluída (`F1.1`–`F1.6` `[x]`) conforme decisões `D-12` e `D-13` (2026-12-07).
- **Fase 2:** `F2.1`–`F2.5` concluídas (`[x]`); **`F2.6` em andamento `[~]`** — API Fastify + Docker Compose endurecidos (`CORS`/`OPTIONS` Capacitor, parsing de erros em `M52Client`/`OllamaClient` e script `verify:f26` integrados na `main`), aguardando `.env` com `x-api-key` rotacionada do M52 e teste real a partir de outro dispositivo autorizado na LAN.
- **Fase 3:** **`F3.1`–`F3.5` concluídas (`[x]`) e integradas na `main`** (`app/` em React + Vite + Capacitor `7.6.11`, `minSdkVersion = 23`, documentado em `13-app-android.md`); **`F3.6` em andamento (`[~]`)** — `app-debug.apk` instalado e renderizado no `SM-M526B` (`Pronto`, `Microfone sob permissão`), restando liberar porta no Firewall do Windows e executar o turno real de voz no aparelho.
- **Implementação:** API local em `server/` com Docker Compose (`hikid-api` saudável em execução local + `ollama` com `qwen2.5:1.5b`) usando `.env` fora do Git; aplicativo React/Capacitor em `app/` com APK de debug (`4,00 MB`) instalado no `SM-M526B` (Android 13).
- **Bloqueios:** regra de entrada no Firewall do Windows (perfil Privado) para a porta local configurada no `.env` pendente de execução em terminal Administrador pelo usuário (sessão atual sem suporte UAC) para concluir o alcance LAN da `F2.6` e o turno de voz em aparelho físico da `F3.6`; uso real por crianças bloqueado por `D-13` até eliminar retenção de ~24 h no M52 (`RNF-02`), rotacionar `x-api-key` do M52, habilitar TLS/HTTPS (`RNF-03`) e adotar armazenamento nativo via Android Keystore (`RNF-09`); audição humana da voz `alba` pendente.
- **Últimas evidências:** validação `verify-f26.mjs` aprovada localmente (`7/7` etapas com turno real via Docker + M52, `timingsMs` total `15,5 s`, zero vazamento em `docker logs`); em `app/`, `npm test` (`5` arquivos, `24/24` testes após corrigir `MODIFY_AUDIO_SETTINGS` + falso `'denied'` de `permissions.query` no Android WebView), `typecheck`, `vite build`, `cap sync` e `gradlew assembleDebug` aprovados (`app-debug.apk` `4.195.869` bytes, SHA-256 `b3dc80866f1ff166d9838fee4052427b501ddb9d4496dc06a93b7ab57a6b6976`); APK reinstalado no `SM-M526B` (`Success`) com UI em estado `Pronto` e `Microfone sob permissão`. Projeto original intacto.

## Decisões

| ID | Decisão | Estado e justificativa |
| --- | --- | --- |
| D-01 | V1 com conversa por voz, resposta em inglês em texto e áudio. | Confirmado pelo usuário; jogos ficam fora. |
| D-02 | Projeto separado, consultando o original sem alterá-lo. | Confirmado pelo usuário. Não há sincronização automática. |
| D-03 | Servidor Linux com Docker na mesma rede do Android. | Confirmado pelo usuário. Recursos e conectividade efetiva ainda precisam de verificação. |
| D-04 | Começar com poucos agentes e uma skill para evolução incremental. | Confirmado pelo usuário. Agentes são opcionais e não são executados automaticamente. |
| D-05 | Validar capacidade e compatibilidade antes de fechar modelos. | Confirmado pelo usuário; evita assumir GPU, RAM ou suporte Linux. |
| D-06 | Capacitor e pipeline totalmente local. | Direção inicial recomendada, sujeita à prova de viabilidade e a decisões de segurança. |
| D-07 | Perfis Luna separados para infraestrutura, documentação e validação. | Confirmado pelo usuário. São definições locais em `.opencode/`; não são descobertos automaticamente no Antigravity (decidido manter sem adaptação por ora) e o carregamento no OpenCode ainda não foi verificado. |
| D-08 | Desenvolvimento e prototipagem inicial em Windows com Docker/WSL2, mantendo validação posterior no servidor Linux alvo (`D-03`). | Confirmado pelo usuário em 2026-12-07. Destrava a Fase 1 localmente sem alterar a meta Linux da V1; medições no Windows não substituem validação no servidor Linux real. |
| D-09 | Compatibilidade Android para qualquer modelo acima de um `minSdk` compatível com a stack (a confirmar na Fase 3), com validação em pelo menos um aparelho Android real nas Fases 3 e 4. | Confirmado pelo usuário em 2026-12-07. Atende `RNF-07` sem acoplar a um aparelho específico, preservando evidência real de microfone, permissões e rede. |
| D-10 | Avaliar o `M52 AI Home Server` (já presente no servidor Linux alvo `D-03`) como provedor de STT e TTS por trás da API do HiKid, definindo o LLM separadamente. | Confirmado como direção de avaliação pelo usuário em 2026-12-07. Evita duplicar STT/TTS no servidor Linux, mas depende de verificar modelos/vozes em inglês, latência, licenças e política de retenção/limpeza de jobs e arquivos (`RNF-02`). |
| D-11 | Manter o `M52 AI Home Server` para STT e TTS e hospedar a API do HiKid + LLM leve (Ollama) em Docker em outro host da rede local (prototipando no Windows/WSL2 e definindo o host Docker final para a V1). | Confirmado pelo usuário em 2026-12-07. Aproveita STT/TTS leves sob demanda sem sobrecarregar os `2,27 GiB` livres do M52 e preserva Docker Compose na API/LLM; exige definir o host Docker de produção e validar latência/retenção no M52. |
| D-12 | Aprovar modelos e limites da Fase 1 (`tiny-q5_1`/`base-q5_1` no M52 + `qwen2.5:1.5b` no Ollama + `pocket-tts alba` com atribuição `CC-BY-4.0`; áudio até `10 s`/`1 MB`; timeout `45 s`) e definir Windows/WSL2 com Docker como host da API + LLM na V1 (Compose portável para Linux). | Confirmado pelo usuário em 2026-12-07. Fecha `F1.1`, `F1.6` e a Fase 1 com base em medições reais (`10-relatorio-viabilidade-fase1.md`). |
| D-13 | Aceitar HTTP em rede local isolada (`RNF-03`) e retenção de ~24 h no M52 (`RNF-02`) apenas para desenvolvimento e testes técnicos/adultos sem dados pessoais, mantendo uso infantil real bloqueado até implementar limpeza/TTL curto no M52 e TLS/HTTPS. | Confirmado pelo usuário em 2026-12-07. Permite validar integração ponta a ponta na V1 de teste sem comprometer a proteção de dados infantis em uso real. |
| D-14 | Implementar a API local da Fase 2 em Node.js + TypeScript (Fastify + Vitest) em Docker (`node:22-alpine`). | Confirmado pelo usuário em 2026-12-07. Alinha linguagem ao frontend React/Capacitor e executa testes nativamente no Windows. |
| D-15 | Adotar Português do Brasil (`pt-BR`) na interface e mensagens de erro da API, mantendo a conversa de voz e respostas da IA em Inglês. | Confirmado pelo usuário em 2026-12-07. Facilita uso por responsáveis e prática de inglês pela criança. |

## Modelo para registrar uma decisão

`ID / data / problema / opções / recomendação e motivo / escolha aprovada / evidências / consequências / estado`.

## Modelo para atualizar uma tarefa

`ID / estado / resultado / evidência ou comando executado / limitações / próxima ação`. Nunca registrar testes como executados sem evidência.
