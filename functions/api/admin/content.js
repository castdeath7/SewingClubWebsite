import { isAuthenticated, jsonResponse } from '../../_lib/auth.js';
import { saveSiteContent } from '../../_lib/db.js';

export async function onRequestPut({ request, env }) {
  if (!(await isAuthenticated(request, env))) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }
  if (!env.DB) {
    return jsonResponse({ error: 'D1 database binding (DB) is not configured.' }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (!body || typeof body !== 'object') {
    return jsonResponse({ error: 'Invalid content object' }, 400);
  }

  try {
    const updatedAt = await saveSiteContent(env.DB, body);
    return jsonResponse({ ok: true, updatedAt });
  } catch (err) {
    return jsonResponse({ error: 'Failed to save site content', detail: err.message }, 500);
  }
}
