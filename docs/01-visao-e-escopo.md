# Visão e escopo

## Objetivo

Entregar um APK de teste que permita conversar em inglês por voz com uma IA servida por um computador Linux na mesma rede, reaproveitando, quando viável e permitido, o comportamento e a interface do HiKid original.

## Público e uso

- Crianças que praticam inglês, com acompanhamento de responsável.
- Primeira entrega destinada a testes controlados, não a distribuição pública.

## Incluído na V1

- Android em um aparelho real; servidor Linux com Docker acessível na rede local.
- Configuração do endereço do servidor e credencial de acesso.
- Gravar ao pressionar e encerrar ao soltar; transcrever a fala; gerar resposta curta em inglês; exibir transcrição e resposta; reproduzir áudio.
- Tratar permissões, indisponibilidade do servidor e falhas de processamento.
- Instruções reproduzíveis para subir o servidor e gerar/instalar um APK de teste.

## Fora da V1

- Publicação em loja, acesso pela internet, contas, múltiplos usuários, sincronização e armazenamento permanente do histórico.
- Jogos, VAD automático, conversas em segundo plano, avaliação avançada, analytics e monetização.
- Modelos rodando no próprio celular. Compatibilidade com iOS e paridade completa com desktop também não são metas.

## Critério de sucesso

Em um aparelho Android real e um servidor Linux na mesma rede, com microfone autorizado, o usuário conclui pelo menos uma conversa por voz: fala, vê a transcrição e a resposta, e ouve o áudio. Falhas comuns apresentam mensagem compreensível. A execução deve ser reproduzível seguindo a documentação. Medições de desempenho serão estabelecidas após a prova de viabilidade.
