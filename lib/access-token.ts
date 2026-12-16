/**
 * Token de acesso assinado (HMAC-SHA256), compatível com Edge e Node.
 * Não é login de usuário: é a "chave de acesso" compartilhada que impede
 * que visitantes sem a senha leiam ou alterem os dados.
 */
export const ACCESS_COOKIE = "rc_access";
export const ACCESS_MAX_AGE_DAYS = 30;

const enc = new TextEncoder();

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function createAccessToken(secret: string, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + ACCESS_MAX_AGE_DAYS * 86400;
  const payload = `v1.${exp}`;
  return `${payload}.${await hmac(secret, payload)}`;
}

export async function verifyAccessToken(token: string | undefined, secret: string, now = Date.now()): Promise<boolean> {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp * 1000 < now) return false;
  return safeEqual(parts[2], await hmac(secret, `${parts[0]}.${parts[1]}`));
}

export function passwordMatches(input: string, expected: string): boolean {
  // compara em tempo constante sobre o maior comprimento
  const len = Math.max(input.length, expected.length);
  let diff = input.length ^ expected.length;
  for (let i = 0; i < len; i++) diff |= (input.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  return diff === 0;
}
