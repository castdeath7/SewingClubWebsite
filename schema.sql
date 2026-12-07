-- Cloudflare D1 Schema for Sewing Club at NAU
-- Run once with: npx wrangler d1 execute sewing-club-db --remote --file=./schema.sql
-- (The API also auto-creates these tables if they don't exist yet.)

CREATE TABLE IF NOT EXISTS site_content (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,           -- 'contact' or 'custom_order'
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  payload TEXT NOT NULL,        -- JSON with message / custom order details
  status TEXT NOT NULL DEFAULT 'new', -- 'new', 'reviewed', 'completed'
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_submissions_created_at ON submissions(created_at DESC);
