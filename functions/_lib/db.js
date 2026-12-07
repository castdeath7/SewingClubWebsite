// Cloudflare D1 database helper with automatic table initialization.

export async function ensureTables(db) {
  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS site_content (
        id TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS submissions (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'new',
        created_at TEXT NOT NULL
      )
    `),
  ]);
}

export async function getSiteContent(db) {
  await ensureTables(db);
  const row = await db
    .prepare('SELECT data, updated_at FROM site_content WHERE id = ?')
    .bind('main')
    .first();
  if (!row) return null;
  try {
    return {
      content: JSON.parse(row.data),
      updatedAt: row.updated_at,
    };
  } catch {
    return null;
  }
}

export async function saveSiteContent(db, contentObj) {
  await ensureTables(db);
  const now = new Date().toISOString();
  const serialized = JSON.stringify(contentObj);
  await db
    .prepare(
      `INSERT INTO site_content (id, data, updated_at)
       VALUES ('main', ?, ?)
       ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
    )
    .bind(serialized, now)
    .run();
  return now;
}

export async function saveSubmission(db, { type, name, email, payload }) {
  await ensureTables(db);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO submissions (id, type, name, email, payload, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'new', ?)`
    )
    .bind(id, type, name, email, JSON.stringify(payload), now)
    .run();
  return { id, createdAt: now };
}

export async function notifyDiscordWebhook(db, env, title, fields) {
  let webhookUrl = env.DISCORD_WEBHOOK_URL || '';
  if (!webhookUrl && db) {
    const stored = await getSiteContent(db);
    webhookUrl = stored?.content?.settings?.discordWebhookUrl || '';
  }
  if (!webhookUrl || !webhookUrl.startsWith('https://discord.com/api/webhooks/')) {
    return;
  }
  try {
    await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [
          {
            title,
            color: 0x23395b,
            fields: fields.map((f) => ({
              name: String(f.name).slice(0, 256),
              value: String(f.value || '—').slice(0, 1024),
              inline: Boolean(f.inline),
            })),
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
  } catch {
    // Non-blocking: never fail a form submission because Discord was unreachable
  }
}
