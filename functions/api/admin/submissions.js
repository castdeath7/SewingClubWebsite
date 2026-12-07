import { isAuthenticated, jsonResponse } from '../../_lib/auth.js';
import { ensureTables } from '../../_lib/db.js';

export async function onRequestGet({ request, env }) {
  if (!(await isAuthenticated(request, env))) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }
  if (!env.DB) {
    return jsonResponse({ submissions: [] });
  }
  await ensureTables(env.DB);
  const { results } = await env.DB.prepare(
    'SELECT id, type, name, email, payload, status, created_at FROM submissions ORDER BY created_at DESC LIMIT 200'
  ).all();

  const submissions = (results || []).map((r) => {
    let payload = {};
    try {
      payload = JSON.parse(r.payload);
    } catch {
      payload = {};
    }
    return {
      id: r.id,
      type: r.type,
      name: r.name,
      email: r.email,
      payload,
      status: r.status,
      createdAt: r.created_at,
    };
  });

  return jsonResponse({ submissions });
}

export async function onRequestPatch({ request, env }) {
  if (!(await isAuthenticated(request, env))) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }
  if (!env.DB) {
    return jsonResponse({ error: 'D1 database not bound' }, 503);
  }
  const body = await request.json();
  const id = String(body?.id || '');
  const status = String(body?.status || '');
  if (!id || !['new', 'reviewed', 'completed'].includes(status)) {
    return jsonResponse({ error: 'Invalid submission id or status' }, 400);
  }
  await ensureTables(env.DB);
  await env.DB.prepare('UPDATE submissions SET status = ? WHERE id = ?').bind(status, id).run();
  return jsonResponse({ ok: true });
}

export async function onRequestDelete({ request, env }) {
  if (!(await isAuthenticated(request, env))) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }
  if (!env.DB) {
    return jsonResponse({ error: 'D1 database not bound' }, 503);
  }
  const url = new URL(request.url);
  const id = url.searchParams.get('id');
  if (!id) {
    return jsonResponse({ error: 'Missing submission id' }, 400);
  }
  await ensureTables(env.DB);
  await env.DB.prepare('DELETE FROM submissions WHERE id = ?').bind(id).run();
  return jsonResponse({ ok: true });
}
