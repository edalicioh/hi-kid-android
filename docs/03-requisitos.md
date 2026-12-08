# Requisitos da V1

Estado geral: **levantados e sujeitos a validação**, não implementados. Critérios quantitativos que dependem do servidor serão definidos após medições.

## Funcionais

| ID | Requisito | Critério de aceite |
| --- | --- | --- |
| RF-01 | Configurar servidor local e credencial. | Endereço válido e credencial podem ser configurados sem recompilar; erros de conexão são informados. |
| RF-02 | Solicitar microfone. | O app solicita permissão quando necessário e explica como prosseguir quando negada. |
| RF-03 | Gravar fala com botão. | Pressionar inicia gravação e soltar a encerra; o estado fica visível. Cancelamento de toque e saída inesperada da tela encerram a captura sem envio acidental. |
| RF-04 | Transcrever fala em inglês. | Servidor recebe a gravação válida e retorna texto ou erro compreensível. |
| RF-05 | Gerar resposta em inglês. | Modelo usa transcrição e contexto necessário da sessão e retorna resposta curta em inglês. |
| RF-06 | Reproduzir resposta. | Resposta é convertida em áudio reproduzível no Android; falha de reprodução é informada. |
| RF-07 | Mostrar conversa. | Transcrição e resposta aparecem na tela na ordem correta, durante a sessão. |
| RF-08 | Indicar estados e erros. | Tela distingue gravação, processamento e reprodução e permite recuperar após erro. |
| RF-09 | Limpar sessão. | Usuário pode iniciar conversa sem histórico anterior; dados temporários são descartados conforme política definida. |
| RF-10 | Operar servidor na rede local. | Documentação permite iniciar e verificar o serviço em Linux com Docker, sem expor acesso à internet por padrão. |

## Não funcionais

| ID | Requisito | Verificação |
| --- | --- | --- |
| RNF-01 | Instalação reproduzível. | Seguir documentação em ambiente Linux e gerar/instalar APK em ambiente Android; registrar versões e dependências efetivas. |
| RNF-02 | Privacidade por padrão. | Não persistir áudio ou transcrições intencionalmente; se arquivos temporários forem indispensáveis, limitar acesso e removê-los inclusive em erros; verificar logs e volumes. |
| RNF-03 | Proteção na rede. | Autenticar requisições, validar entrada e limitar tamanho, duração e tempo; expor só o necessário. Token em HTTP não oferece confidencialidade: TLS ou rede confiável isolada deve ser decidido antes de testes com dados reais. Validar compatibilidade do transporte e das permissões com Android/Capacitor, sem enfraquecer globalmente a segurança. |
| RNF-04 | Dados infantis. | Evitar identificadores pessoais; avaliar orientação ao responsável, consentimento, política de privacidade e exigências legais antes de uso por crianças ou distribuição. |
| RNF-05 | Resiliência. | Sem servidor, permissão ou resposta de modelo, informar estado e permitir nova tentativa sem travar. Interrupções, como saída da tela durante gravação, encerram a captura e liberam o microfone. |
| RNF-06 | Desempenho mensurável. | Medir tempo total e por etapa, memória e uso de CPU/GPU no hardware real; estabelecer metas após a prova. |
| RNF-07 | Compatibilidade. | Definir versão mínima de Android e arquitetura do servidor após levantamento e teste em dispositivo real; não assumir valores. |
| RNF-08 | Manutenibilidade. | Interfaces entre captura, API e provedores de IA devem permitir teste isolado e substituição; evitar abstrações sem uso. |
| RNF-09 | Segurança de segredos. | Não armazenar tokens no repositório, APK como valor fixo, logs ou exemplos; definir armazenamento e distribuição adequados. |
| RNF-10 | Acessibilidade básica. | Botões identificados, alvos de toque adequados, estados também em texto e contraste a verificar no dispositivo. |
| RNF-11 | Uso local. | Fluxo completo em rede local sem chamadas a nuvem depois de modelos e dependências instalados, se a prova de viabilidade confirmar. Downloads iniciais podem exigir internet. |

## Rastreabilidade

- RF-04 a RF-06 e RNF-06/RNF-11: prova de viabilidade na fase 1.
- RF-04 a RF-10 e RNF-02 a RNF-05/RNF-09: API e servidor na fase 2.
- RF-01 a RF-03 e RF-06 a RF-09, RNF-07/RNF-10: Android na fase 3.
- Todos os requisitos aplicáveis: validação integrada na fase 4.

## Pontos em aberto

- **Já definidos (`D-08`–`D-15`, `F1.2`–`F1.6`, `F3.1`):** ambiente host da V1 (Windows/WSL2 com Docker + M52 `arm64`), modelos (`tiny-q5_1`/`base-q5_1` + `qwen2.5:1.5b` + `pocket-tts` `alba`), formato de áudio (`.m4a`/`.wav` até `10 s`/`1 MB` na entrada; `.wav` `24 kHz` mono na saída), limites/latência medidos (`~10,9–13,9 s`, timeout `45 s`), idioma da interface (`pt-BR` na UI/erros e inglês na conversa), retenção de sessão em memória e `minSdkVersion = 23` (Android 6.0) gerado no Capacitor 7 (`app/android/variables.gradle`, ainda pendente de validação física).
- **Pendentes para concluir `F2.6`, `F3.6`, Fase 4 e uso real:** teste real em rede LAN (`F2.6` após `.env`), validação em aparelho Android físico com microfone/rede reais (`F3.6`/`RF-01`–`RF-03`/`RNF-07`), migração de credenciais no app para armazenamento com Android Keystore (`RNF-09`), e habilitação de TLS/HTTPS + eliminação da retenção de ~24 h no M52 antes de uso real por crianças (`D-13`, `RNF-02`, `RNF-03`, `RNF-04`).
