# Sewing Club at NAU — Website & Officer Admin

A fast, zero-dependency website built for **Cloudflare Pages** (100% free tier) with instant auto-deploys from GitHub `main`, a non-technical **Officer Admin Portal (`/admin.html`)**, a **Shopping Cart with Stripe Checkout**, **Square/Stripe per-item links**, an interactive **Events Calendar** with `.ics` downloads, and an editable **FAQ** page.

---

## Project Structure

```text
sewing-club-nau/
├── public/                 # Static frontend deployed by Cloudflare Pages
│   ├── index.html          # Public website (Home, Creations, Shop, Custom, Events, Connect, About, FAQ)
│   ├── admin.html          # Officer Admin Portal (/admin.html)
│   ├── styles.css          # Unified responsive design system
│   ├── admin.css           # Admin dashboard styles
│   ├── default-data.js     # Initial seed content
│   ├── app.js              # Public SPA router, Cart drawer, Stripe checkout, Calendar, Forms
│   ├── admin.js            # Visual CMS (Events, Shop, Creations, FAQ sections, About, Links, Inbox)
│   └── assets/             # Club logo & classroom photo
├── functions/              # Cloudflare Pages Functions (serverless backend, zero npm deps)
│   ├── _lib/auth.js        # HMAC-SHA256 HttpOnly cookie authentication
│   ├── _lib/db.js          # Cloudflare D1 database & Discord webhook helper
│   └── api/                # /api/content, /api/checkout, /api/submit/*, /api/admin/*
├── schema.sql              # Cloudflare D1 SQLite schema
└── wrangler.toml           # Cloudflare Pages configuration
```

---

## 5-Minute Free Deployment (GitHub → Cloudflare Pages)

### 1. Push to GitHub
Create a new GitHub repository and push this folder to the `main` branch:
```bash
git init
git add .
git commit -m "Initial Sewing Club at NAU website"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### 2. Connect to Cloudflare Pages
1. Log in to the [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select your GitHub repository.
3. Configure build settings:
   - **Production branch:** `main`
   - **Build command:** *(leave empty)*
   - **Build output directory:** `public`
4. Click **Save and Deploy**. Any future push to `main` will automatically deploy in seconds!

### 3. Create & Bind the Free D1 Database (Stores Admin Edits & Form Inbox)
1. In Cloudflare Dashboard → **Storage & Databases** → **D1 SQL Database** → **Create**.
2. Name it `sewing-club-db`.
3. Open your Pages project → **Settings** → **Bindings** → **Add** → **D1 database**:
   - **Variable name:** `DB`
   - **D1 database:** `sewing-club-db`
4. *(Optional)* Copy the database ID into `wrangler.toml` if you plan to run `wrangler` locally. Tables are created automatically on first request, or you can run `schema.sql` in the D1 Console.

### 4. Set Environment Secrets (Admin Password & Optional Stripe)
Open your Pages project → **Settings** → **Variables and Secrets** → **Add**:

| Variable Name | Type | Description |
| :--- | :--- | :--- |
| `ADMIN_PASSWORD` | Secret | Password officers use to sign in at `/admin.html` |
| `SESSION_SECRET` | Secret *(optional)* | Any random 32+ character string for signing login cookies |
| `STRIPE_SECRET_KEY` | Secret *(optional)* | Your Stripe secret key (`sk_live_...` or `sk_test_...`) to enable multi-item Cart checkout |
| `DISCORD_WEBHOOK_URL` | Secret *(optional)* | Discord channel webhook URL to receive instant alerts for Contact & Custom Order forms |

5. Trigger a quick **Retry deployment** in Cloudflare Pages so the new bindings and secrets take effect.

---

## Using the Officer Admin Portal
- Go to `https://your-site.pages.dev/admin.html` (or click **Officer Login** in the footer).
- Sign in with your `ADMIN_PASSWORD`.
- Edit **Events**, **Shop Items** (photos, options, Square/Stripe payment links, featured toggle), **Creations Gallery**, **FAQ Sections**, **About & Officers**, and **Site Links** (Discord, Instagram, Facebook, Email, Join Club URL).
- Click **Save & Publish** — updates go live immediately!

### Local Testing (Without Cloudflare)
You can preview locally with any static file server (e.g., `python3 -m http.server 8080 -d public` or `npx wrangler pages dev public`). In local static preview mode, sign into `/admin.html` with the demo password `nau-sewing-admin` to test editing in your browser's `localStorage`.
