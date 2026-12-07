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
  const message = String(body?.message || '').trim();

  if (!name || !email || !message) {
    return jsonResponse({ error: 'Please fill out your name, email, and message.' }, 400);
  }

  if (env.DB) {
    await saveSubmission(env.DB, {
      type: 'contact',
      name,
      email,
      payload: { message },
    });
  }

  await notifyDiscordWebhook(env.DB, env, 'New Contact Message — Sewing Club Website', [
    { name: 'Name', value: name, inline: true },
    { name: 'Email', value: email, inline: true },
    { name: 'Message', value: message },
  ]);

  return jsonResponse({ ok: true, message: 'Message received! An officer will get back to you soon.' });
}
