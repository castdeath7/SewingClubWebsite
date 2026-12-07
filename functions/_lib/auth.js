// Zero-dependency HMAC-SHA256 session cookie authentication for Cloudflare Pages Functions.

const COOKIE_NAME = 'scn_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function toHex(buffer) {
  return [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function signPayload(payload, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return toHex(sig);
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function getAuthSecret(env) {
  // Uses SESSION_SECRET if provided, otherwise derives signing key from ADMIN_PASSWORD.
  return env.SESSION_SECRET || env.ADMIN_PASSWORD || '';
}

export async function createSessionCookie(env, requestUrl) {
  const secret = getAuthSecret(env);
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `admin.${exp}`;
  const sig = await signPayload(payload, secret);
  const token = `${payload}.${sig}`;
  const isHttps = new URL(requestUrl).protocol === 'https:';
  const secureFlag = isHttps ? ' Secure;' : '';
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS};${secureFlag}`;
}

export function clearSessionCookie(requestUrl) {
  const isHttps = new URL(requestUrl).protocol === 'https:';
  const secureFlag = isHttps ? ' Secure;' : '';
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0;${secureFlag}`;
}

export async function isAuthenticated(request, env) {
  const secret = getAuthSecret(env);
  if (!secret) return false;

  const cookieHeader = request.headers.get('Cookie') || '';
  const match = cookieHeader
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE_NAME}=`));

  if (!match) return false;
  const token = match.slice(COOKIE_NAME.length + 1);
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [role, expStr, sig] = parts;
  if (role !== 'admin') return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const expectedSig = await signPayload(`${role}.${expStr}`, secret);
  return timingSafeEqual(sig, expectedSig);
}

export function checkPassword(input, env) {
  const configured = env.ADMIN_PASSWORD || '';
  if (!configured || typeof input !== 'string') return false;
  return timingSafeEqual(input, configured);
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}
