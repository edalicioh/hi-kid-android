import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hikid.android',
  appName: 'HiKid',
  webDir: 'dist',
  server: {
    // D-13: O esquema 'http' no Android WebView evita bloqueio de mixed-content ao
    // acessar a API local em HTTP na LAN durante testes técnicos da V1 (sem dados
    // pessoais). Deve retornar para 'https' assim que TLS/HTTPS for habilitado.
    androidScheme: 'http',
  },
};

export default config;
