---
name: hikid-evolucao
description: Organiza e executa evolução incremental do HiKid Android por objetivos, requisitos e tarefas pequenas; use ao planejar ou implementar fases, revisar escopo da V1, consultar o original ou atualizar o estado do projeto.
---

# Evolução incremental do HiKid Android

## Fluxo

1. Leia `AGENTS.md` e os documentos de visão, requisitos, fases e estado do projeto. Identifique a fase, o objetivo e a tarefa atual; não presuma que um item está concluído.
2. Consulte em modo de leitura os trechos pertinentes do HiKid original listados em `docs/02-referencias.md`. Se o original não estiver disponível, solicite o caminho ou declare a limitação. Não copie recursos sem considerar licença e atribuição.
3. Quebre o trabalho em pequenas tarefas com resultado observável, dependências e verificação. Priorize a menor mudança útil para a V1; destaque o que fica para depois.
4. Quando houver decisões ou informação faltante, apresente opções e uma recomendação fundamentada ao usuário. Se uma proposta aumentar o escopo, inclua também a opção de manter o plano atual e explique o impacto; respeite uma mudança claramente decidida pelo usuário. Não bloqueie uma ação trivial já autorizada por perguntas desnecessárias.
5. Execute apenas o escopo autorizado. Não presuma acesso ao servidor, capacidade do hardware, segurança da rede ou compatibilidade dos modelos.
6. Verifique o resultado com testes proporcionais, registre evidências e limitações reais e atualize `docs/05-fases-e-tarefas.md` e `docs/06-estado-e-decisoes.md` quando o estado mudar.
7. Relate objetivo, resultado, testes, pendências e próximo passo em português. Não marque uma fase concluída apenas porque uma tarefa foi executada.

## Cuidados

- Os dados são potencialmente de crianças: minimize dados e retenção, evite logs de conteúdo e não alegue segurança sem validação.
- Autenticação por token em HTTP não cifra o tráfego. Não exponha serviços à internet por padrão.
- Não faça ações destrutivas, instalação ou acesso remoto sem autorização pertinente.
