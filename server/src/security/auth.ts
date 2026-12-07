import crypto from 'node:crypto';

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/** Extrai o token de um cabecalho Authorization Bearer. */
export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match?.[1] ?? null;
}

/** Compara token Bearer em tempo constante contra o segredo configurado. */
export function verifyBearerToken(authHeader: string | undefined, expectedToken: string): boolean {
  const token = extractBearerToken(authHeader);
  if (!token || !expectedToken) return false;
  return crypto.timingSafeEqual(sha256(token), sha256(expectedToken));
}
