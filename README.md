# HiKid Android

Projeto independente para adaptar o HiKid ao Android, mantendo o projeto original como referência de leitura.

## Objetivo da V1

Em uma rede local, a criança pressiona um botão para falar inglês no Android e recebe uma resposta curta em inglês, exibida em texto e reproduzida em áudio. Um servidor Linux executa a API e os componentes de IA; Docker é o meio pretendido de instalação.

**Estado atual:** Fases 0 e 1 concluídas; na Fase 2 (`F2.1`–`F2.5` concluídas), a API local (`server/`) e o `docker-compose.yml` estão implementados e testados localmente com mocks e container Docker, aguardando o teste de turno real em rede (`F2.6`). Ainda não há aplicativo Android ou APK.

## Comece por aqui

1. [Visão e escopo](docs/01-visao-e-escopo.md)
2. [Referências e levantamento do original](docs/02-referencias.md)
3. [Requisitos funcionais e não funcionais](docs/03-requisitos.md)
4. [Arquitetura inicial e decisões abertas](docs/04-arquitetura.md)
5. [Fases, objetivos e tarefas](docs/05-fases-e-tarefas.md)
6. [Estado do projeto e decisões](docs/06-estado-e-decisoes.md)
7. [Regras para agentes](AGENTS.md)
8. [Inventário do servidor](docs/07-inventario-servidor.md)
9. [Revisão e cenários de validação](docs/08-revisao-e-validacao.md)
10. [Viabilidade, compatibilidade e licenças](docs/09-viabilidade-e-licencas.md)
11. [Relatório de viabilidade da Fase 1](docs/10-relatorio-viabilidade-fase1.md)
12. [Contrato da API local](docs/11-contrato-api.md)
13. [Operação do servidor local](docs/12-operacao-servidor.md)

Os perfis `luna-infra`, `luna-documentacao` e `luna-validacao` estão em `.opencode/agents/`. São definições locais; sua descoberta e execução dependem de abrir uma sessão OpenCode neste projeto e ainda precisam ser verificadas.

O próximo trabalho técnico é concluir o teste real em rede da API (`F2.6` em `docs/12-operacao-servidor.md`, após rotacionar a chave do M52 e criar o `.env` local) e iniciar o aplicativo React/Capacitor mínimo da Fase 3.
