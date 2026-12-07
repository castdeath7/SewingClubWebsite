import { jsonResponse } from '../_lib/auth.js';
import { getSiteContent } from '../_lib/db.js';

export async function onRequestGet({ env }) {
  if (!env.DB) {
    return jsonResponse({ content: null, mode: 'unconfigured', stripeEnabled: Boolean(env.STRIPE_SECRET_KEY) });
  }
  try {
    const result = await getSiteContent(env.DB);
    return jsonResponse({
      content: result?.content || null,
      updatedAt: result?.updatedAt || null,
      mode: 'd1',
      stripeEnabled: Boolean(env.STRIPE_SECRET_KEY),
    });
  } catch (err) {
    return jsonResponse({ error: 'Database read failed', detail: err.message }, 500);
  }
}
