# Aplicativo Android mínimo (`F3.1`–`F3.5`)

**Status:** tarefas `F3.1` a `F3.5` concluídas (`[x]`); **`F3.6` em andamento (`[~]`)** — ambiente JDK 21 + Android SDK instalado, APK de debug compilado e validado via `aapt2`, restando instalação e execução de um turno real em aparelho Android físico conectado à API (`F2.6`).  
**Decisões vinculadas:** `D-06`, `D-09`, `D-12`, `D-13`, `D-15`.  
**Contrato de referência:** [`docs/11-contrato-api.md`](./11-contrato-api.md).

---

## 1. Visão geral e independência (`D-02`, `docs/09-viabilidade-e-licencas.md`)

O aplicativo em `app/` foi implementado de raiz em React + TypeScript + Vite + Capacitor Android, **sem copiar código, layouts, ícones ou assets visuais** do projeto original nem da biblioteca `animal-island-ui`.  
Toda a interface, rótulos, estados e mensagens de erro estão em **português do Brasil (`pt-BR`)**, mantendo apenas a conversa de voz/texto com a IA em inglês (`D-15`).

---

## 2. Estrutura de pastas e arquitetura em `app/`

```text
app/
├── .gitignore
├── capacitor.config.ts
├── index.html
├── package.json
├── package-lock.json
├── tsconfig.json
├── vite.config.ts
├── android/                                     # Projeto Android gerado pelo Capacitor
│   ├── variables.gradle
│   └── app/src/main/
│       ├── AndroidManifest.xml                  # Permissões INTERNET, RECORD_AUDIO, MODIFY_AUDIO_SETTINGS + networkSecurityConfig
│       └── res/xml/network_security_config.xml  # Cleartext HTTP restrito a testes V1 (D-13)
└── src/
    ├── App.tsx                                  # Máquina de estados, UI mobile e orquestração da sessão
    ├── main.tsx                                 # Ponto de entrada React
    ├── styles.css                               # Estilos mobile-first e alto contraste
    ├── types/
    │   └── api.ts                               # Tipos aderentes a docs/11-contrato-api.md
    ├── services/
    │   ├── apiClient.ts                         # checkHealth, checkAuth, sendTurn, deleteSession e ApiClientError
    │   ├── settingsStorage.ts                   # Validação, normalização e persistência local da configuração
    │   ├── audioRecorder.ts                     # Permissão de microfone e gravação push-to-talk
    │   └── audioPlayer.ts                       # Decodificação WAV Base64, reprodução e revogação de ObjectURL
    └── test/
        ├── setup.ts
        ├── apiClient.test.ts
        ├── audioPlayer.test.ts
        ├── audioRecorder.test.ts
        ├── settingsStorage.test.ts
        └── App.test.tsx
```

### Responsabilidades por módulo

- **`src/services/apiClient.ts`:** comunica-se com a API Fastify local:
  - `checkHealth(baseUrl, signal?)` -> `GET /health`
  - `checkAuth(config, signal?)` -> `GET /api/v1/auth/check` (`Authorization: Bearer <token>`)
  - `sendTurn(config, input, signal?)` -> `POST /api/v1/turns` (`multipart/form-data` com campo `audio`, `sessionId` e `durationMs`), timeout padrão de `45.000 ms` (`DEFAULT_SERVER_LIMITS.turnTimeoutMs`) e parse de erros padronizados `{ error: { code, message } }` em `ApiClientError`.
  - `deleteSession(config, sessionId, signal?)` -> `DELETE /api/v1/sessions/:sessionId` esperando `204`.
- **`src/services/settingsStorage.ts`:** valida URL (`http://` ou `https://` sem barra final, sem query/credenciais embutidas) e token Bearer (`>= 16` caracteres, sem espaços), abstraindo `@capacitor/preferences` com fallback para `localStorage` atrás da interface `SettingsStorageDriver`.
- **`src/services/audioRecorder.ts`:** consulta permissão via `navigator.permissions?.query` na web (retornando `'prompt'` inicialmente em plataforma Capacitor nativa para evitar falso `'denied'` do WebView Android antes de `getUserMedia`) e solicita microfone via `navigator.mediaDevices.getUserMedia({ audio: true })`; seleciona formato compatível (`audio/mp4`, `audio/webm;codecs=opus`, `audio/webm` ou `audio/ogg;codecs=opus`), descarta toques `< 300 ms`, encerra automaticamente ao atingir o limite (`10.000 ms` padrão) e libera imediatamente `track.stop()` em cancelamentos (`pointercancel`, `blur`, `visibilitychange` oculto, `pagehide` e desmontagem) sem enviar áudio acidentalmente.
- **`src/services/audioPlayer.ts`:** decodifica `audio.data` (Base64 -> `Uint8Array` -> `Blob` `audio/wav` -> `URL.createObjectURL`), reproduz via `HTMLAudioElement`, garante `URL.revokeObjectURL` em sucesso, erro ou parada (`stop()`), e guarda apenas a última resposta em memória para **"Ouvir novamente"** sem nova chamada à API.
- **`src/App.tsx`:** mantém a máquina de estados explícita (`unconfigured`, `idle`, `recording`, `processing`, `speaking`, `error`), histórico cronológico apenas em RAM da sessão, modal de Configurações (`RF-01`), botão **"Segurar para falar"** com alvo de toque amplo (`132px` × `132px`, `touch-action: none`, `user-select: none`, `aria-pressed`) e suporte básico a teclado, além do botão **"Nova conversa"** (`DELETE /api/v1/sessions/:sessionId`).

---

## 3. Versões instaladas e configuração Android observada

### Pacotes JavaScript (`app/package-lock.json`)

| Pacote | Versão instalada |
| --- | --- |
| `react` / `react-dom` | `18.3.1` |
| `vite` | `6.4.6` |
| `typescript` | `5.9.3` |
| `vitest` | `3.2.7` |
| `@testing-library/react` | `16.3.3` |
| `jsdom` | `26.1.0` |
| `@capacitor/core` | `7.6.11` |
| `@capacitor/cli` | `7.6.11` |
| `@capacitor/android` | `7.6.11` |
| `@capacitor/preferences` | `7.0.4` |

### Projeto Android gerado (`app/android/variables.gradle`)

Valores efetivamente gerados por `npx cap add android`:

- `minSdkVersion = 23` (Android 6.0)
- `compileSdkVersion = 35`
- `targetSdkVersion = 35`

Observação sobre microfone no WebView Capacitor 7: em `app/node_modules/@capacitor/android/capacitor/src/main/java/com/getcapacitor/BridgeWebChromeClient.java` (linhas 107–120), o método `onPermissionRequest` trata `android.webkit.resource.AUDIO_CAPTURE` solicitando **tanto `Manifest.permission.MODIFY_AUDIO_SETTINGS` quanto `Manifest.permission.RECORD_AUDIO`** via `RequestMultiplePermissions`. Por isso ambas precisam estar declaradas em `AndroidManifest.xml`; validado em aparelho real Samsung `SM-M526B` (Android 13, `granted=true` no sistema) com UI exibindo `Microfone sob permissão`, restando executar um turno de fala no aparelho (`F3.6`).

---

## 4. Rede local (`D-13`), HTTPS futuro e segurança (`RNF-02`, `RNF-03`, `RNF-09`)

1. **Esquema do WebView e cleartext HTTP (`D-13`):**
   - `app/capacitor.config.ts` define `server: { androidScheme: 'http' }` para evitar bloqueio de *mixed-content* no Android WebView ao acessar a API local em HTTP (`http://192.168.x.x:8080`) durante os testes técnicos da V1.
   - `app/android/app/src/main/res/xml/network_security_config.xml` configura `<base-config cleartextTrafficPermitted="true">` mantendo `<certificates src="system" />` para não enfraquecer validação TLS de conexões HTTPS.
   - **Transição obrigatória antes de uso real / produção:** habilitar TLS/HTTPS na API local, alterar `androidScheme` para `'https'` em `app/capacitor.config.ts` e alterar `cleartextTrafficPermitted="false"` em `network_security_config.xml`.
2. **Privacidade e segredos (`RNF-02`, `RNF-09`):**
   - Nenhum IP real de LAN nem token fixo existe no código, exemplos ou testes.
   - Não há `console.log`, `console.warn` ou `console.error` com token Bearer, áudio bruto, `transcript` ou `replyText`.
   - O histórico da conversa reside apenas na memória RAM do componente durante a sessão ativa e é descartado ao clicar em **"Nova conversa"** ou **"Limpar credenciais"**.
   - **Pendência aberta (`RNF-09`):** na V1 de teste, endereço e token são armazenados via `@capacitor/preferences` / `localStorage` sem criptografia em Android Keystore. Antes de distribuição ou uso por crianças, migrar o armazenamento de credenciais para solução respaldada por Keystore nativo.
3. **Avisos e atribuições na interface (`D-12`, `D-13`):**
   - Banner visível na tela: `Ambiente V1 de teste em rede local (HTTP) — somente para testes técnicos/adultos, sem dados pessoais ou uso infantil real.`
   - Rodapé visível na tela: `Voz: Kyutai pocket-tts (CC-BY-4.0)`.

---

## 5. Verificação executada em `app/` (sem build nativo APK)

Comandos executados após a última alteração em `app/`:

- `npm run typecheck` (`tsc --noEmit`): aprovado sem erros.
- `npm test` (`vitest run`): **5 arquivos / 24 testes aprovados** (`audioPlayer.test.ts` `3`, `settingsStorage.test.ts` `3`, `apiClient.test.ts` `9`, `audioRecorder.test.ts` `6` incluindo plataforma nativa Capacitor, `App.test.tsx` `3`), incluindo verificação de limpeza de `track.stop()`, revogação de `URL.createObjectURL`, recuperação de erros, chamada `DELETE /api/v1/sessions/:sessionId` e ausência de vazamento de token/transcrição em `console.*`.
- `npm run build` (`tsc --noEmit && vite build`): aprovado (36 módulos transformados, saída em `app/dist/`).
- `npx cap sync android`: executado com sucesso em `0.104s` via Node/npm, copiando `app/dist/` para o projeto Android e registrando `@capacitor/preferences@7.0.4`.

---

## 6. Compilação do APK de debug e pendência física (`F3.6`)

> **Requisito de JDK (`JavaVersion.VERSION_21`):** `app/android/app/capacitor.build.gradle` e `@capacitor/android/capacitor/build.gradle` definem `JavaVersion.VERSION_21`; portanto o build nativo exige **JDK 21 LTS** (e não JDK 17).

### Ambiente instalado e verificado na máquina (`D:\dev\tools`)

- **JDK:** Eclipse Temurin `21.0.13.1+2` LTS (`D:\dev\tools\jdk-21`)
- **Android CLI (`cmdline-tools`):** `commandlinetools-win-17093898` (`D:\dev\tools\android-sdk\cmdline-tools\latest\bin\android.exe`)
- **Pacotes Android SDK:** `platform-tools 37.0.3`, `platforms/android-35`, `build-tools/35.0.0` (além de `build-tools/34.0.0` baixado automaticamente pelo Gradle `8.11.1` / AGP `8.7.2`, cache em `D:\dev\tools\.gradle`)
- **Variáveis de ambiente (`User`):** `JAVA_HOME`, `ANDROID_HOME`, `ANDROID_SDK_ROOT` e `GRADLE_USER_HOME`

### Evidência do build (`app-debug.apk`)

- **Comando executado em `app/android/`:** `.\gradlew.bat assembleDebug --no-daemon` (`BUILD SUCCESSFUL`, `112` tarefas: `28` executadas, `84` up-to-date)
- **Artefato gerado:** `app/android/app/build/outputs/apk/debug/app-debug.apk` (`4.195.869` bytes / `4,00 MB`)
- **SHA-256:** `b3dc80866f1ff166d9838fee4052427b501ddb9d4496dc06a93b7ab57a6b6976`
- **Validação `aapt2 dump badging`:**
  - `package: name='com.hikid.android' versionCode='1' versionName='1.0'`
  - `minSdkVersion:'23'` (`Android 6.0`) / `targetSdkVersion:'35'` / `compileSdkVersion='35'`
  - Permissões declaradas: `android.permission.INTERNET`, `android.permission.RECORD_AUDIO` e `android.permission.MODIFY_AUDIO_SETTINGS`
- **Verificação em aparelho físico (`SM-M526B`, Android 13 / SDK 33, `arm64-v8a`):**
  - `adb install -r` -> `Success`; `MainActivity` aberta e UI WebView validada em estado `Pronto` (`Servidor configurado`, `Microfone sob permissão`, botão `Segurar para falar`, aviso `D-13` e atribuição `CC-BY-4.0`, sem vazar token na tela).

### Próximos passos para fechar `F3.6` em aparelho real

1. Conectar o aparelho Android por USB com Depuração USB habilitada (ou transferir `app-debug.apk` para o aparelho).
2. Instalar via ADB a partir da raiz do repositório:
   ```powershell
   adb install -r app/android/app/build/outputs/apk/debug/app-debug.apk
   ```
3. Conectar o aparelho à mesma rede Wi-Fi local da API `hikid-api` (`F2.6`), configurar endereço HTTP local e `HIKID_API_TOKEN` na tela de Configurações, usar **"Testar conexão"** e executar ao menos um turno completo de voz verificando permissão de microfone, envio, transcrição, resposta em inglês e reprodução real do áudio.
