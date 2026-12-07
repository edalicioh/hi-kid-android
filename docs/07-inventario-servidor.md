# Inventário do servidor Linux

**Estado:** concluído para o escopo da V1 (`F1.1` fechada conforme `D-12` em `2026-12-07`): ambiente Windows + Docker/WSL2 confirmado como host da API + LLM e `M52 AI Home Server` (`arm64`) inventariado via API autorizada. Comandos Linux acima ficam mantidos como referência para eventual migração futura para servidor Linux dedicado.

## Objetivo

Identificar os recursos disponíveis antes de escolher modelos de reconhecimento de fala, linguagem e síntese. Não instalar nada, iniciar containers ou alterar o servidor nesta etapa.

## Comandos para o usuário

Execute em um terminal do servidor Linux e envie a saída, após revisá-la. Os comandos apenas consultam versão do sistema, arquitetura, processador, memória, espaço do sistema de arquivos atual, possíveis controladores gráficos e versões do Docker/Compose. `lscpu`, `lspci` e `nvidia-smi` podem não estar instalados; nesse caso o comando informa a ausência.

```bash
printf '\n--- Sistema e arquitetura ---\n'
grep -E '^(NAME|VERSION|VERSION_ID)=' /etc/os-release 2>/dev/null || true
uname -m

printf '\n--- CPU ---\n'
if command -v lscpu >/dev/null 2>&1; then
  lscpu | grep -E '^(Architecture|CPU\(s\)|Model name|Thread\(s\) per core|Core\(s\) per socket|Socket\(s\)):' || true
else
  echo 'lscpu nao instalado'
fi

printf '\n--- Memoria ---\n'
free -h

printf '\n--- Espaco no local atual ---\n'
df -h .

printf '\n--- GPU ---\n'
if command -v lspci >/dev/null 2>&1; then
  lspci | grep -iE 'vga compatible|3d controller|display controller' || echo 'Nenhuma GPU listada'
else
  echo 'lspci nao instalado'
fi
if command -v nvidia-smi >/dev/null 2>&1; then
  nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader
else
  echo 'nvidia-smi nao instalado'
fi

printf '\n--- Docker ---\n'
docker --version
docker compose version
```

O relatório não precisa conter senhas, tokens, endereços IP, nome de usuário, nome do servidor, arquivos de configuração ou `docker inspect`. Revise a saída e oculte dados que considere sensíveis antes de compartilhar. `df -h .` mostra apenas o volume do diretório atual; caso os modelos sejam armazenados em outro volume, verificar esse local em seguida.

Informe também o modelo do celular e a versão Android, que podem ser consultados nas configurações do aparelho. Não é necessário enviar número de série ou identificadores.

## Registro sanitizado — Servidor Linux alvo (D-03)

Confirmado pelo usuário em `2026-12-07` que este servidor já executa o serviço `M52 AI Home Server` (`v0.1.0`, FastAPI/OpenAPI), com rotas de STT e TTS protegidas por `x-api-key` e sem rotas de LLM no OpenAPI observado. Em consultas autenticadas realizadas em `2026-12-07` (`/api/v1/health`, `/api/v1/system/resources`, `/api/v1/stt/*` e `/api/v1/tts/*`, todas `HTTP 200`), os metadados revelaram ambiente `arm64` em Termux/proot (`termux-arm64` e `ubuntu-proot-arm64`), sem confirmação de Docker ou GPU.

| Item | Resultado |
| --- | --- |
| Distribuição e versão | Parcial via API: runtimes reportados como `termux-arm64` (STT) e `ubuntu-proot-arm64` (TTS); distribuição/SO exatos pendentes. |
| Arquitetura | `arm64` (observado nos metadados de runtime da API) |
| CPU | `8` núcleos lógicos/CPUs (`cpu_count: 8`; carga em repouso `0.0, 0.0, 0.0`); modelo exato pendente. |
| Memória total/disponível | `5,25 GiB` total / `2,27 GiB` disponíveis na leitura (`5.632.008.192 B` / `2.438.643.712 B`) |
| Espaço e volume relevante | `106,8 GiB` total / `70,2 GiB` livres na leitura (`114.678.525.952 B` / `75.420.061.696 B`) |
| GPU e memória | Pendente (não reportada por `/api/v1/system/resources`; inferência STT/TTS configurada em runtimes `arm64` Termux/proot) |
| Docker e Compose | Pendente (não verificado; ambiente Termux/proot em `arm64` pode não suportar Docker) |
| Celular e Android (D-09) | Alvo: qualquer modelo acima de um `minSdk` compatível com a stack (a confirmar na Fase 3). Aparelho real para validação (Fases 3 e 4): pendente de informar na Fase 3. |

GPU listada não garante suporte no Docker. A confirmação de aceleração em container depende de teste próprio posterior, com autorização.

### Catálogos STT e TTS observados no M52 AI Home Server (2026-12-07)

- **Saúde (`/api/v1/health`):** `{"status":"ok"}` (`HTTP 200`).
- **STT (`/api/v1/stt/models` e `/api/v1/stt/languages`):** idiomas `auto`, `pt`, `en` (tradução alvo `en`). Modelos disponíveis sob demanda (`unloaded_on_demand`), provedor `whisper.cpp` `1.9.6`, licença **`MIT`**, runtime `termux-arm64`:
  - `tiny-q5_1`: `30,7 MiB` em disco (`32.152.673 B`), pico RSS medido ~`245 MiB` (`257.122.304 B`, nota do servidor: teste sintético de 300 s).
  - `base-q5_1`: `56,9 MiB` em disco (`59.707.625 B`), pico RSS medido ~`193 MiB` (`202.276.864 B`, nota do servidor: teste sintético de 3,48 s).
- **TTS (`/api/v1/tts/models`, `/api/v1/tts/languages` e `/api/v1/tts/voices`):** idiomas `pt`, `en` (nota do servidor: *"regional accents have not been perceptually validated"*). Modelo disponível sob demanda (`unloaded_on_demand`):
  - `pocket-tts` (`3.3.0`, provedor `kyutai`), licença **`CC-BY-4.0`** (exige atribuição), runtime `ubuntu-proot-arm64`, `430,1 MiB` em disco (`451.038.730 B`), pico RSS medido ~`468 MiB` (`490.737.664 B`, nota do servidor: requisição de 1000 caracteres; varia conforme entrada).
  - Vozes disponíveis: `alba` (`en`) e `rafael` (`pt`).
- **Pendências deste host:** validar qualidade e latência reais em inglês (`F1.3`/`F1.5`), verificar política de exclusão/retenção de jobs e arquivos temporários (`RNF-02`), e confirmar se há Docker ou capacidade para LLM neste host (`2,27 GiB` livres de RAM tornam LLM local aqui restrito).

## Registro sanitizado — Ambiente de desenvolvimento e prototipagem (Windows, D-08)

Coleta somente leitura executada localmente em `2026-12-07` (sem instalação de pacotes, sem inicialização de containers e sem dados sensíveis).

| Item | Resultado observado |
| --- | --- |
| Sistema operacional | Microsoft Windows 11 Pro (`10.0.26300`), 64 bits |
| CPU | 13th Gen Intel(R) Core(TM) i5-13450HX (10 núcleos físicos / 16 processadores lógicos) |
| Memória total / livre na leitura | `15.69 GB` total / `4.11 GB` livres no momento da leitura |
| Espaço em disco | `C:` `237.4 GB` total (`51.6 GB` livres) · `D:` `700 GB` total (`256.4 GB` livres) |
| GPU | NVIDIA GeForce RTX 3050 6GB Laptop GPU (`6144 MiB` VRAM, driver `581.95` via `nvidia-smi`; driver Windows `32.0.15.8195`) e Intel(R) UHD Graphics (driver `32.0.101.7088`) |
| Docker e Compose | Docker `29.8.0` (`build 88096ef`) e Docker Compose `v5.5.1`; daemon Linux verificado (`OSType=linux`, `Arch=x86_64`, `CPUs=8`, `MemTotal=3.049.496.576 B` / ~`2,84 GiB`). |
| WSL2 | WSL `2.6.3.0` (kernel `6.6.87.2-1`); `.wslconfig` limita a VM a `memory=3GB`, `swap=2GB`, `processors=8`; distros `Ubuntu-26.04` (WSL 2) e `docker-desktop` (WSL 2). |
| Ferramentas de desenvolvimento | Node `v24.19.0`, npm `11.17.0`, Git `2.53.0.windows.1`, `adb` (`Android Debug Bridge version 1.0.41`); Python apenas stub `WindowsApps` (`py` não instalado); `java` (JDK), `ANDROID_HOME`/`ANDROID_SDK_ROOT`, Android SDK padrão e Android Studio não detectados |

Observações:
- O suporte à GPU dentro de containers Docker/WSL2 ainda não foi testado; além disso, resultados medidos no Windows (inclusive eventual uso de GPU) não comprovam desempenho ou compatibilidade no servidor Linux alvo (`D-03`).
- Atenção ao consumo de RAM (`4.11 GB` livres no momento da leitura) e espaço em `C:` (`51.6 GB` livres, disco padrão de volumes WSL2/Docker) ao baixar imagens e modelos.
- A ausência de JDK e Android SDK não bloqueia a Fase 1 (servidor/IA em Docker), mas será pré-requisito para a Fase 3 (build do APK).
