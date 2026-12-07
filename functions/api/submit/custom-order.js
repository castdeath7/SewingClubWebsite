import { jsonResponse } from '../../_lib/auth.js';
import { saveSubmission, notifyDiscordWebhook } from '../../_lib/db.js';

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON' }, 400);
  }

  const name = String(body?.name || '').trim();
  const email = String(body?.email || '').trim();
  const details = String(body?.details || '').trim();
  const basedOn = String(body?.basedOn || 'Custom Idea').trim();
  const budget = String(body?.budget || 'Not specified').trim();
  const neededBy = String(body?.neededBy || 'Flexible').trim();

  if (!name || !email || !details) {
    return jsonResponse({ error: 'Please enter your name, email, and what you would like made.' }, 400);
  }

  if (env.DB) {
    await saveSubmission(env.DB, {
      type: 'custom_order',
      name,
      email,
      payload: { basedOn, details, budget, neededBy },
    });
  }

  await notifyDiscordWebhook(env.DB, env, 'New Custom Order Request — Sewing Club Website', [
    { name: 'Name', value: name, inline: true },
    { name: 'Email', value: email, inline: true },
    { name: 'Based On', value: basedOn, inline: true },
    { name: 'Budget', value: budget, inline: true },
    { name: 'Needed By', value: neededBy, inline: true },
    { name: 'Requested Changes / Details', value: details },
  ]);

  return jsonResponse({
    ok: true,
    message: 'Custom order request sent! An officer will review it and reply with a price and timeline.',
  });
}
