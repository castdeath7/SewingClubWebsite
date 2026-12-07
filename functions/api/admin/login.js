import { checkPassword, createSessionCookie, jsonResponse } from '../../_lib/auth.js';

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_PASSWORD) {
    return jsonResponse(
      { error: 'ADMIN_PASSWORD secret is not configured in Cloudflare Pages yet.' },
      503
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON' }, 400);
  }

  if (!checkPassword(body?.password, env)) {
    return jsonResponse({ error: 'Incorrect password.' }, 401);
  }

  const cookie = await createSessionCookie(env, request.url);
  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': cookie });
}
