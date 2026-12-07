// Sewing Club at NAU — Frontend SPA
// Works both on Cloudflare Pages (backed by D1 + Stripe Pages Functions)
// and locally / before D1 is configured (falls back to default-data.js + localStorage).

(function () {
  const LOCAL_DATA_KEY = 'scn_site_data_v1';
  const LOCAL_CART_KEY = 'scn_cart_v1';
  const LOCAL_SUBS_KEY = 'scn_submissions_v1';

  let siteData = structuredClone(window.SCN_DEFAULT_DATA);
  let stripeEnabled = false;
  let cart = loadCart();

  // UI state
  let shopCategory = 'All';
  let shopSort = 'newest';
  let creationsCategory = 'All';
  let eventsView = 'list'; // 'list' | 'calendar'
  let calYear = 2026;
  let calMonth = 11; // 0-indexed (11 = December)
  let selectedDateFilter = null;
  let customBasedOnId = '';

  // =========================================================================
  // Utilities
  // =========================================================================
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '#';
    if (
      raw.startsWith('https://') ||
      raw.startsWith('http://') ||
      raw.startsWith('mailto:') ||
      raw.startsWith('/') ||
      raw.startsWith('data:image/')
    ) {
      return raw;
    }
    return `https://${raw}`;
  }

  function formatMoney(num) {
    const n = Number(num) || 0;
    return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
  }

  function formatMoneyDetailed(num) {
    return `$${(Number(num) || 0).toFixed(2)}`;
  }

  function parseISODate(dateStr) {
    const [y, m, d] = String(dateStr || '').split('-').map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d);
  }

  function formatFullDate(dateStr) {
    const dt = parseISODate(dateStr);
    if (!dt) return dateStr || '';
    return dt.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function getMonthShort(dateStr) {
    const dt = parseISODate(dateStr);
    return dt ? dt.toLocaleDateString('en-US', { month: 'short' }).toUpperCase() : 'TBD';
  }

  function getDayPadded(dateStr) {
    const dt = parseISODate(dateStr);
    return dt ? String(dt.getDate()).padStart(2, '0') : '--';
  }

  function statusBadgeClass(status) {
    const s = String(status || '').toLowerCase();
    if (s.includes('sold')) return 'badge-sold';
    if (s.includes('left') || s.includes('low')) return 'badge-low';
    return 'badge-available';
  }

  function photoMarkup(src, alt, placeholderLabel = 'Photo placeholder') {
    if (src) {
      return `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" />`;
    }
    return `
      <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
        <circle cx="8.5" cy="8.5" r="1.5"></circle>
        <polyline points="21 15 16 10 5 21"></polyline>
      </svg>
      <span class="photo-placeholder-label">${esc(placeholderLabel)}</span>
    `;
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3600);
  }

  // =========================================================================
  // Data Loading
  // =========================================================================
  async function loadSiteData() {
    // Check local preview overrides first (used if testing locally before D1)
    try {
      const localRaw = localStorage.getItem(LOCAL_DATA_KEY);
      if (localRaw) {
        siteData = { ...structuredClone(window.SCN_DEFAULT_DATA), ...JSON.parse(localRaw) };
      }
    } catch {}

    // Fetch live D1 content from Cloudflare Pages Function
    try {
      const res = await fetch('/api/content', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        stripeEnabled = Boolean(json.stripeEnabled);
        if (json.content) {
          siteData = { ...structuredClone(window.SCN_DEFAULT_DATA), ...json.content };
        }
      }
    } catch {
      // Offline / file:// preview — gracefully stay on default/local data
    }

    // Center calendar on first upcoming event month
    if (siteData.events && siteData.events.length > 0) {
      const sorted = [...siteData.events].sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const firstDt = parseISODate(sorted[0].date);
      if (firstDt) {
        calYear = firstDt.getFullYear();
        calMonth = firstDt.getMonth();
      }
    }
  }

  // =========================================================================
  // Cart State & Stripe Checkout
  // =========================================================================
  function loadCart() {
    try {
      const raw = localStorage.getItem(LOCAL_CART_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveCart() {
    try {
      localStorage.setItem(LOCAL_CART_KEY, JSON.stringify(cart));
    } catch {}
    updateCartBadge();
  }

  function updateCartBadge() {
    const badge = document.getElementById('cart-badge');
    const totalQty = cart.reduce((sum, item) => sum + (item.quantity || 1), 0);
    if (!badge) return;
    if (totalQty > 0) {
      badge.textContent = String(totalQty);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  function addToCart(item, option = '', note = '') {
    const key = `${item.id}::${option}::${note}`;
    const existing = cart.find((c) => c.key === key);
    if (existing) {
      existing.quantity += 1;
    } else {
      cart.push({
        key,
        id: item.id,
        title: item.title,
        price: Number(item.price) || 0,
        image: (item.images && item.images[0]) || '',
        option,
        note,
        paymentLink: item.paymentLink || '',
        quantity: 1,
      });
    }
    saveCart();
    renderCartDrawer();
    openCartDrawer();
    showToast(`Added "${item.title}" to cart`, 'success');
  }

  function openCartDrawer() {
    document.getElementById('cart-backdrop')?.classList.remove('hidden');
    document.getElementById('cart-drawer')?.classList.remove('hidden');
    renderCartDrawer();
  }

  function closeCartDrawer() {
    document.getElementById('cart-backdrop')?.classList.add('hidden');
    document.getElementById('cart-drawer')?.classList.add('hidden');
  }

  function renderCartDrawer() {
    const bodyEl = document.getElementById('cart-drawer-body');
    const footerEl = document.getElementById('cart-drawer-footer');
    if (!bodyEl || !footerEl) return;

    if (cart.length === 0) {
      bodyEl.innerHTML = `
        <div class="cart-empty">
          <p style="font-size:17px;font-weight:700;color:var(--navy);margin:0 0 8px;">Your cart is empty</p>
          <p style="margin:0 0 20px;">Browse handmade pieces crafted by NAU Sewing Club members.</p>
          <a href="/shop" class="btn btn-primary btn-sm" data-link id="cart-browse-shop">Browse Shop</a>
        </div>
      `;
      footerEl.innerHTML = '';
      document.getElementById('cart-browse-shop')?.addEventListener('click', closeCartDrawer);
      return;
    }

    bodyEl.innerHTML = cart
      .map(
        (c, idx) => `
      <div class="cart-item">
        <div class="cart-item-img photo-box">
          ${photoMarkup(c.image, c.title, '')}
        </div>
        <div class="cart-item-info">
          <div class="cart-item-title">${esc(c.title)}</div>
          <div class="cart-item-meta">
            ${formatMoneyDetailed(c.price)} each
            ${c.option ? ` · ${esc(c.option)}` : ''}
            ${c.note ? `<br/>Note: ${esc(c.note)}` : ''}
          </div>
          <div class="cart-item-controls">
            <div class="qty-group">
              <button type="button" class="qty-btn" data-qty-delta="-1" data-idx="${idx}" aria-label="Decrease quantity">−</button>
              <span class="qty-val">${c.quantity}</span>
              <button type="button" class="qty-btn" data-qty-delta="1" data-idx="${idx}" aria-label="Increase quantity">+</button>
            </div>
            <button type="button" class="remove-btn" data-remove-idx="${idx}">Remove</button>
          </div>
        </div>
      </div>
    `
      )
      .join('');

    const subtotal = cart.reduce((sum, c) => sum + c.price * c.quantity, 0);
    const singleDirectLink = cart.length === 1 && cart[0].paymentLink ? cart[0].paymentLink : '';

    footerEl.innerHTML = `
      <div class="cart-total-row">
        <span>Subtotal</span>
        <span>${formatMoneyDetailed(subtotal)}</span>
      </div>
      <p style="font-size:13px;color:var(--muted);margin:0;">
        ${esc(siteData.settings.checkoutNote || 'Pickup at a club meeting on campus.')}
      </p>
      <button type="button" class="btn btn-primary btn-block" id="stripe-checkout-btn">
        Checkout with Stripe
      </button>
      ${
        singleDirectLink
          ? `<a href="${esc(safeUrl(singleDirectLink))}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-block btn-sm">Pay via Direct Item Link</a>`
          : ''
      }
      <button type="button" class="btn btn-secondary btn-block btn-sm" id="cart-request-btn">
        Arrange Pickup / Order by Message
      </button>
    `;

    bodyEl.querySelectorAll('[data-qty-delta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const delta = Number(btn.dataset.qtyDelta);
        if (!cart[idx]) return;
        cart[idx].quantity += delta;
        if (cart[idx].quantity <= 0) cart.splice(idx, 1);
        saveCart();
        renderCartDrawer();
      });
    });

    bodyEl.querySelectorAll('[data-remove-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeIdx);
        cart.splice(idx, 1);
        saveCart();
        renderCartDrawer();
      });
    });

    document.getElementById('stripe-checkout-btn')?.addEventListener('click', handleStripeCheckout);
    document.getElementById('cart-request-btn')?.addEventListener('click', () => {
      const summary = cart
        .map((c) => `${c.quantity}x ${c.title}${c.option ? ` (${c.option})` : ''}${c.note ? ` [${c.note}]` : ''}`)
        .join(', ');
      closeCartDrawer();
      navigate(`/custom?note=${encodeURIComponent(`Cart order: ${summary}`)}`);
    });
  }

  async function handleStripeCheckout() {
    const btn = document.getElementById('stripe-checkout-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Connecting to Stripe…';
    }
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: cart }),
      });
      const json = await res.json();
      if (res.ok && json.url) {
        window.location.href = json.url;
        return;
      }
      if (json.code === 'STRIPE_NOT_CONFIGURED') {
        showToast('Stripe key not set yet — use "Arrange Pickup / Order by Message" or add STRIPE_SECRET_KEY in Cloudflare.', 'error');
      } else {
        showToast(json.error || 'Could not start Stripe checkout.', 'error');
      }
    } catch {
      showToast('Stripe checkout requires Cloudflare Pages deployment with STRIPE_SECRET_KEY set.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Checkout with Stripe';
      }
    }
  }

  // =========================================================================
  // Shared Header & Footer Sync
  // =========================================================================
  function syncChrome(activeRoute) {
    const s = siteData.settings || {};
    const links = s.links || {};

    const brandNameEl = document.getElementById('header-brand-name');
    const footerBrandEl = document.getElementById('footer-brand-name');
    const footerTaglineEl = document.getElementById('footer-tagline');
    const logoEl = document.getElementById('header-logo');
    const footerJoinEl = document.getElementById('footer-join-link');
    const yearEl = document.getElementById('footer-year');

    if (brandNameEl) brandNameEl.textContent = s.clubName || 'Sewing Club at NAU';
    if (footerBrandEl) footerBrandEl.textContent = s.clubName || 'Sewing Club at NAU';
    if (footerTaglineEl) footerTaglineEl.textContent = s.tagline || '';
    if (logoEl && s.logoUrl) logoEl.src = s.logoUrl;
    if (footerJoinEl) footerJoinEl.href = safeUrl(links.joinClub || '/connect');
    if (yearEl) yearEl.textContent = String(new Date().getFullYear());

    const pillsEl = document.getElementById('footer-social-pills');
    if (pillsEl) {
      const pills = [];
      if (links.instagram) {
        pills.push(`<a class="footer-pill" href="${esc(safeUrl(links.instagram))}" target="_blank" rel="noopener noreferrer">Instagram</a>`);
      }
      if (links.discord) {
        pills.push(`<a class="footer-pill" href="${esc(safeUrl(links.discord))}" target="_blank" rel="noopener noreferrer">Discord</a>`);
      }
      if (links.email) {
        const mailHref = links.email.startsWith('mailto:') ? links.email : `mailto:${links.email}`;
        pills.push(`<a class="footer-pill" href="${esc(mailHref)}">Email</a>`);
      }
      pillsEl.innerHTML = pills.join('');
    }

    document.querySelectorAll('.nav-link, .mobile-nav-link').forEach((el) => {
      el.classList.toggle('active', el.dataset.route === activeRoute);
    });
  }

  // =========================================================================
  // Brand Social Icons (crisp inline SVGs)
  // =========================================================================
  function renderSocialCards() {
    const links = siteData.settings?.links || {};
    const cards = [
      {
        name: 'Instagram',
        sub: 'Project photos & meeting updates',
        url: links.instagram || 'https://instagram.com/',
        bg: 'linear-gradient(135deg, #F58529 0%, #DD2A7B 55%, #8134AF 100%)',
        icon: `<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>`,
      },
      {
        name: 'Discord',
        sub: 'Chat with members & officers',
        url: links.discord || 'https://discord.gg/',
        bg: '#5865F2',
        icon: `<svg width="34" height="34" viewBox="0 0 24 24" fill="white"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>`,
      },
      {
        name: 'Facebook',
        sub: 'Community announcements',
        url: links.facebook || 'https://facebook.com/',
        bg: '#1877F2',
        icon: `<svg width="34" height="34" viewBox="0 0 24 24" fill="white"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>`,
      },
    ];

    return `
      <div class="social-grid">
        ${cards
          .map(
            (c) => `
          <a href="${esc(safeUrl(c.url))}" target="_blank" rel="noopener noreferrer" class="social-card">
            <div>
              <div class="social-card-label">${esc(c.name)}</div>
              <div class="social-card-sub">${esc(c.sub)}</div>
            </div>
            <div class="social-icon-wrap" style="background:${c.bg}">
              ${c.icon}
            </div>
          </a>
        `
          )
          .join('')}
      </div>
    `;
  }

  // =========================================================================
  // Page Views
  // =========================================================================
  function renderHome() {
    syncChrome('home');
    const s = siteData.settings;
    const featured = (siteData.shopItems || []).filter((i) => i.featured).slice(0, 4);
    const displayFeatured = featured.length > 0 ? featured : (siteData.shopItems || []).slice(0, 4);

    return `
      <section class="hero-wrap">
        <div class="container">
          <div class="hero-card">
            ${s.heroImage ? `<img src="${esc(s.heroImage)}" alt="Sewing Club at NAU" class="hero-bg" />` : ''}
            <div class="hero-overlay"></div>
            <div class="hero-content">
              <h1 class="hero-title">${esc(s.heroTitle || 'Welcome to the Sewing Club at NAU')}</h1>
              <p class="hero-subtitle">${esc(s.heroSubtitle || s.tagline)}</p>
              <div class="hero-cta-row">
                <a href="/about" class="btn btn-secondary" data-link>Learn More</a>
                <a href="/connect" class="btn btn-accent" data-link>Join the Club</a>
              </div>
            </div>
          </div>

          <div class="promo-grid">
            <a href="/shop" class="promo-card" data-link>
              <div class="promo-card-media">
                <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
              </div>
              <div class="promo-card-body">
                <h2>Shop Items</h2>
                <p>Browse handmade items crafted by sewing club students.</p>
                <span class="promo-card-link">Explore the shop →</span>
              </div>
            </a>

            <a href="/events" class="promo-card" data-link>
              <div class="promo-card-media">
                <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              </div>
              <div class="promo-card-body">
                <h2>Club Events</h2>
                <p>See upcoming workshops, open sew nights, and markets.</p>
                <span class="promo-card-link">View calendar →</span>
              </div>
            </a>
          </div>
        </div>
      </section>

      <section class="page-section">
        <div class="container">
          <h2 class="section-heading section-heading-center">Featured Items</h2>
          <div class="featured-band" style="margin-top:0;">
            <div class="featured-grid">
              ${displayFeatured
                .map(
                  (item) => `
                <a href="/shop/${encodeURIComponent(item.id)}" class="featured-card" data-link>
                  <div class="photo-box">
                    ${photoMarkup(item.images?.[0], item.title)}
                  </div>
                  <span class="price-pill">${formatMoney(item.price)}</span>
                  <div class="featured-card-body">
                    <h3 class="featured-card-title">${esc(item.shortTitle || item.title)}</h3>
                  </div>
                </a>
              `
                )
                .join('')}
            </div>
          </div>

          <div style="margin-top:56px;">
            <h2 class="section-heading section-heading-center">Social Media</h2>
            ${renderSocialCards()}
          </div>
        </div>
      </section>
    `;
  }

  function renderCreations() {
    syncChrome('creations');
    const items = siteData.creations || [];
    const categories = ['All', ...new Set(items.map((c) => c.category).filter(Boolean))];
    const filtered = creationsCategory === 'All' ? items : items.filter((c) => c.category === creationsCategory);

    return `
      <section class="page-section">
        <div class="container">
          <div class="page-header">
            <h1 class="page-title">Club Creations</h1>
            <p class="page-subtitle">Items the club has made in the past (and can make for you in the future!)</p>
          </div>

          <div class="filter-bar">
            <div class="filter-controls">
              <select class="filter-select" id="creations-category-filter" aria-label="Filter creations by category">
                ${categories
                  .map(
                    (cat) =>
                      `<option value="${esc(cat)}" ${cat === creationsCategory ? 'selected' : ''}>Category: ${esc(cat)}</option>`
                  )
                  .join('')}
              </select>
            </div>
          </div>

          <div class="cards-grid-3">
            ${filtered
              .map(
                (c) => `
              <article class="creation-card">
                <div class="photo-box">
                  ${photoMarkup(c.image, c.title)}
                </div>
                <div class="creation-card-body">
                  <div class="creation-card-meta">
                    <h2 class="creation-card-title">${esc(c.title)}</h2>
                    ${c.category ? `<span class="badge badge-sand">${esc(c.category)}</span>` : ''}
                  </div>
                  ${c.caption ? `<p class="creation-card-caption">${esc(c.caption)}</p>` : ''}
                  <div class="creation-cta-row">
                    <span class="creation-cta-label">Like this?</span>
                    <a href="/custom?basedOn=${encodeURIComponent(`creation:${c.id}`)}" class="btn btn-accent btn-sm" data-link>Get a custom order!</a>
                  </div>
                </div>
              </article>
            `
              )
              .join('')}
          </div>
        </div>
      </section>
    `;
  }

  function renderShop() {
    syncChrome('shop');
    const allItems = siteData.shopItems || [];
    const categories = ['All', ...new Set(allItems.map((i) => i.category).filter(Boolean))];
    let items = shopCategory === 'All' ? [...allItems] : allItems.filter((i) => i.category === shopCategory);

    if (shopSort === 'price-asc') {
      items.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (shopSort === 'price-desc') {
      items.sort((a, b) => Number(b.price) - Number(a.price));
    } else {
      items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    }

    return `
      <section class="page-section">
        <div class="container">
          <div class="page-header">
            <h1 class="page-title">Items for sale</h1>
            <p class="page-subtitle">Handmade items for sale by club members. Every purchase supports club supplies and events.</p>
          </div>

          <div class="filter-bar">
            <div class="filter-controls">
              <select class="filter-select" id="shop-category-filter" aria-label="Filter items by category">
                ${categories
                  .map(
                    (cat) =>
                      `<option value="${esc(cat)}" ${cat === shopCategory ? 'selected' : ''}>Category: ${esc(cat)}</option>`
                  )
                  .join('')}
              </select>
              <select class="filter-select" id="shop-sort-filter" aria-label="Sort items">
                <option value="newest" ${shopSort === 'newest' ? 'selected' : ''}>Sort: Newest</option>
                <option value="price-asc" ${shopSort === 'price-asc' ? 'selected' : ''}>Sort: Price (Low to High)</option>
                <option value="price-desc" ${shopSort === 'price-desc' ? 'selected' : ''}>Sort: Price (High to Low)</option>
              </select>
            </div>
          </div>

          <div class="cards-grid-3">
            ${items
              .map(
                (item) => `
              <article class="product-card">
                <a href="/shop/${encodeURIComponent(item.id)}" class="photo-box" data-link>
                  ${photoMarkup(item.images?.[0], item.title)}
                </a>
                <div class="product-card-body">
                  <div class="product-card-top">
                    <a href="/shop/${encodeURIComponent(item.id)}" data-link>
                      <h2 class="product-card-title">${esc(item.shortTitle || item.title)}</h2>
                    </a>
                    <span class="product-card-price">${formatMoney(item.price)}</span>
                  </div>
                  <p class="product-card-specs">${esc(item.shortSpecs || item.materials || '')}</p>
                  <div class="product-card-footer">
                    <span class="badge ${statusBadgeClass(item.status)}">${esc(item.status || 'Available')}</span>
                    <a href="/shop/${encodeURIComponent(item.id)}" class="btn btn-secondary btn-sm" data-link>View Details</a>
                  </div>
                </div>
              </article>
            `
              )
              .join('')}
          </div>

          <div class="cta-banner">
            <div>
              <h3>Don’t see exactly what you want?</h3>
              <p>Open any item to ask for a different color, size, or fabric.</p>
            </div>
            <a href="/custom" class="btn btn-accent" data-link>Request a custom piece</a>
          </div>
        </div>
      </section>
    `;
  }

  function renderItemDetail(itemId) {
    syncChrome('shop');
    const item = (siteData.shopItems || []).find((i) => i.id === itemId);
    if (!item) {
      return `
        <section class="page-section">
          <div class="container">
            <h1 class="page-title">Item not found</h1>
            <p class="page-subtitle">That item may have been removed or sold out.</p>
            <p style="margin-top:20px;"><a href="/shop" class="btn btn-primary" data-link>Back to Shop</a></p>
          </div>
        </section>
      `;
    }

    const images = item.images && item.images.length > 0 ? item.images : ['', '', '', ''];
    const thumbLabels = ['Front', 'Back', 'Detail', 'In use'];
    const options = Array.isArray(item.options) ? item.options : [];
    const related = (siteData.shopItems || []).filter((i) => i.id !== item.id).slice(0, 3);
    const isSoldOut = String(item.status || '').toLowerCase().includes('sold');

    return `
      <section class="page-section-tight">
        <div class="container">
          <nav class="breadcrumbs" aria-label="Breadcrumb">
            <a href="/shop" data-link>Shop</a>
            <span>›</span>
            <a href="/shop" data-link>Items for sale</a>
            <span>›</span>
            <span class="crumb-current">${esc(item.shortTitle || item.title)}</span>
          </nav>

          <div class="item-detail-grid">
            <div>
              <div class="item-gallery-main photo-box" id="item-main-photo">
                ${photoMarkup(images[0], item.title, 'Main product photo')}
              </div>
              <div class="item-thumbs">
                ${images
                  .slice(0, 4)
                  .map(
                    (img, idx) => `
                  <button type="button" class="item-thumb photo-box ${idx === 0 ? 'active' : ''}" data-thumb-idx="${idx}">
                    ${photoMarkup(img, `${item.title} ${thumbLabels[idx] || idx + 1}`, thumbLabels[idx] || `Photo ${idx + 1}`)}
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>

            <div class="item-info">
              <h1 class="page-title" style="margin:0;">${esc(item.title)}</h1>
              <div class="item-price-row">
                <span class="item-price-lg">${formatMoneyDetailed(item.price)}</span>
                <span class="badge ${statusBadgeClass(item.status)}">${esc(item.status || 'Available')}</span>
              </div>

              <p style="font-size:17px;color:var(--muted);margin:0;">${esc(item.description)}</p>

              <div class="spec-card">
                ${item.materials ? `<div class="spec-row"><span class="spec-label">Materials</span><span class="spec-value">${esc(item.materials)}</span></div>` : ''}
                ${item.size ? `<div class="spec-row"><span class="spec-label">Size</span><span class="spec-value">${esc(item.size)}</span></div>` : ''}
                ${item.madeBy ? `<div class="spec-row"><span class="spec-label">Made by</span><span class="spec-value">${esc(item.madeBy)}</span></div>` : ''}
                ${item.care ? `<div class="spec-row"><span class="spec-label">Care</span><span class="spec-value">${esc(item.care)}</span></div>` : ''}
              </div>

              ${
                options.length > 0
                  ? `
                <div>
                  <div class="form-label" style="margin-bottom:8px;">${esc(item.optionLabel || 'Option')}</div>
                  <div class="option-pills" id="item-option-pills">
                    ${options
                      .map(
                        (opt, idx) =>
                          `<button type="button" class="option-pill ${idx === 0 ? 'active' : ''}" data-opt="${esc(opt)}">${esc(opt)}</button>`
                      )
                      .join('')}
                  </div>
                </div>
              `
                  : ''
              }

              ${
                item.allowCustomNote
                  ? `
                <div class="form-field" style="margin-bottom:0;">
                  <label class="form-label" for="item-custom-note">Custom note (optional)</label>
                  <input type="text" id="item-custom-note" class="form-input" placeholder="${esc(item.customNotePlaceholder || 'Add color, thread, or pickup notes…')}" />
                </div>
              `
                  : ''
              }

              <div class="item-actions-row">
                <button type="button" class="btn btn-primary" id="add-to-cart-btn" ${isSoldOut ? 'disabled' : ''}>
                  ${isSoldOut ? 'Sold Out' : 'Add to Cart'}
                </button>
                ${
                  item.paymentLink && !isSoldOut
                    ? `<a href="${esc(safeUrl(item.paymentLink))}" target="_blank" rel="noopener noreferrer" class="btn btn-accent">Buy Now</a>`
                    : ''
                }
                <a href="/custom?basedOn=${encodeURIComponent(`shop:${item.id}`)}" class="btn btn-secondary" data-link>
                  Request a custom version
                </a>
              </div>

              <p class="item-footnote">${esc(siteData.settings.checkoutNote || 'Purchases can be picked up at a club meeting on campus.')}</p>
            </div>
          </div>
        </div>
      </section>

      ${
        related.length > 0
          ? `
        <section class="page-section section-sand">
          <div class="container">
            <h2 class="section-heading">You might also like</h2>
            <div class="cards-grid-3">
              ${related
                .map(
                  (r) => `
                <article class="product-card">
                  <a href="/shop/${encodeURIComponent(r.id)}" class="photo-box" data-link>
                    ${photoMarkup(r.images?.[0], r.title)}
                  </a>
                  <div class="product-card-body">
                    <div class="product-card-top">
                      <a href="/shop/${encodeURIComponent(r.id)}" data-link>
                        <h3 class="product-card-title">${esc(r.shortTitle || r.title)}</h3>
                      </a>
                      <span class="product-card-price">${formatMoney(r.price)}</span>
                    </div>
                    <p class="product-card-specs">${esc(r.shortSpecs || '')}</p>
                    <div class="product-card-footer">
                      <span class="badge ${statusBadgeClass(r.status)}">${esc(r.status || 'Available')}</span>
                    </div>
                  </div>
                </article>
              `
                )
                .join('')}
            </div>
          </div>
        </section>
      `
          : ''
      }
    `;
  }

  function renderCustomOrder(queryParams) {
    syncChrome('custom');
    const basedOnParam = queryParams.get('basedOn') || customBasedOnId || '';
    const prefillNote = queryParams.get('note') || '';

    const allRefs = [
      ...(siteData.shopItems || []).map((i) => ({
        key: `shop:${i.id}`,
        label: `${i.title} · ${formatMoney(i.price)}`,
        short: i.shortTitle || i.title,
        image: i.images?.[0] || '',
      })),
      ...(siteData.creations || []).map((c) => ({
        key: `creation:${c.id}`,
        label: `${c.title} (Past Creation)`,
        short: c.title,
        image: c.image || '',
      })),
    ];

    const selectedRef = allRefs.find((r) => r.key === basedOnParam) || null;

    return `
      <section class="page-section-tight">
        <div class="container">
          <nav class="breadcrumbs" aria-label="Breadcrumb">
            <a href="/creations" data-link>Creations</a>
            <span>›</span>
            ${selectedRef ? `<span>${esc(selectedRef.short)}</span><span>›</span>` : ''}
            <span class="crumb-current">Custom request</span>
          </nav>

          <div class="page-header">
            <h1 class="page-title">Request a Custom Piece</h1>
            <p class="page-subtitle">Tell us what you’d like and an officer will reply within a few days with a price and timeline.</p>
          </div>

          <div class="two-col-layout">
            <form class="surface-card" id="custom-order-form">
              <div class="based-on-bar">
                <div class="based-on-thumb photo-box">
                  ${photoMarkup(selectedRef?.image || '', selectedRef?.short || 'Custom', selectedRef ? '' : 'Idea')}
                </div>
                <div class="based-on-meta">
                  <div class="based-on-kicker">Based on</div>
                  <select class="form-select" id="custom-based-on" style="margin-top:4px;padding:8px 12px;font-weight:700;">
                    <option value="Brand new custom idea">Brand new custom idea</option>
                    ${allRefs
                      .map(
                        (r) =>
                          `<option value="${esc(r.label)}" data-ref-key="${esc(r.key)}" ${selectedRef?.key === r.key ? 'selected' : ''}>${esc(r.label)}</option>`
                      )
                      .join('')}
                  </select>
                </div>
              </div>

              <div class="form-grid-2">
                <div class="form-field">
                  <label class="form-label" for="custom-name">Name</label>
                  <input type="text" id="custom-name" class="form-input" placeholder="Your name" required />
                </div>
                <div class="form-field">
                  <label class="form-label" for="custom-email">Email</label>
                  <input type="email" id="custom-email" class="form-input" placeholder="you@nau.edu" required />
                </div>
              </div>

              <div class="form-field">
                <label class="form-label" for="custom-details">What would you like changed or made?</label>
                <textarea id="custom-details" class="form-textarea" placeholder="e.g. navy fabric, a zipper on top, longer straps…" required>${esc(prefillNote)}</textarea>
              </div>

              <div class="form-grid-2">
                <div class="form-field">
                  <label class="form-label" for="custom-budget">Budget</label>
                  <select id="custom-budget" class="form-select">
                    <option value="">Select a range</option>
                    <option value="Under $15">Under $15</option>
                    <option value="$15 – $30">$15 – $30</option>
                    <option value="$30 – $50">$30 – $50</option>
                    <option value="$50+">$50+</option>
                    <option value="Flexible / Ask for quote">Flexible / Ask for quote</option>
                  </select>
                </div>
                <div class="form-field">
                  <label class="form-label" for="custom-needed-by">Needed by</label>
                  <input type="date" id="custom-needed-by" class="form-input" />
                </div>
              </div>

              <button type="submit" class="btn btn-primary" id="custom-submit-btn">Send Request</button>
            </form>

            <aside class="sand-card">
              <h2 class="section-heading" style="font-size:26px;margin-bottom:4px;">What happens next</h2>
              <div class="steps-list">
                <div class="step-item">
                  <span class="step-num">1</span>
                  <span>We review your request at our next meeting.</span>
                </div>
                <div class="step-item">
                  <span class="step-num">2</span>
                  <span>An officer emails you a price and timeline.</span>
                </div>
                <div class="step-item">
                  <span class="step-num">3</span>
                  <span>You approve, and we start sewing!</span>
                </div>
                <div class="step-item">
                  <span class="step-num">4</span>
                  <span>Pick up your piece at a club meeting.</span>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </section>
    `;
  }

  function buildCalendarData(year, month) {
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const monthLabel = new Date(year, month, 1).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
    });

    const eventsByDate = {};
    for (const ev of siteData.events || []) {
      if (!eventsByDate[ev.date]) eventsByDate[ev.date] = [];
      eventsByDate[ev.date].push(ev);
    }

    return { firstDay, daysInMonth, monthLabel, eventsByDate };
  }

  function renderEvents() {
    syncChrome('events');
    const allEvents = [...(siteData.events || [])].sort((a, b) =>
      String(a.date).localeCompare(String(b.date))
    );
    const filteredEvents = selectedDateFilter
      ? allEvents.filter((e) => e.date === selectedDateFilter)
      : allEvents;

    const { firstDay, daysInMonth, monthLabel, eventsByDate } = buildCalendarData(calYear, calMonth);
    const weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

    // Mini sidebar calendar cells
    let miniCells = '';
    for (let i = 0; i < firstDay; i++) miniCells += `<div></div>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const hasEv = Boolean(eventsByDate[iso]);
      const isSelected = selectedDateFilter === iso;
      miniCells += `
        <button type="button" class="calendar-day ${hasEv ? 'has-event' : ''} ${isSelected ? 'selected' : ''}" ${hasEv ? `data-cal-date="${iso}"` : 'disabled'}>
          ${d}
        </button>
      `;
    }

    // Full calendar grid cells
    let fullCells = '';
    for (let i = 0; i < firstDay; i++) fullCells += `<div class="full-cal-cell empty"></div>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayEvents = eventsByDate[iso] || [];
      fullCells += `
        <div class="full-cal-cell">
          <span class="full-cal-num">${d}</span>
          ${dayEvents
            .map(
              (ev) =>
                `<a href="/events/${encodeURIComponent(ev.id)}" class="full-cal-chip" data-link>${esc(ev.title)}</a>`
            )
            .join('')}
        </div>
      `;
    }

    return `
      <section class="page-section">
        <div class="container">
          <div class="page-header-row">
            <div>
              <h1 class="page-title">Upcoming Events</h1>
              <p class="page-subtitle">Workshops, open sew nights, and markets. Everyone is welcome; no sign-up needed unless noted.</p>
            </div>
            <div class="view-toggle" role="tablist" aria-label="Events view">
              <button type="button" class="view-toggle-btn ${eventsView === 'list' ? 'active' : ''}" data-events-view="list">List</button>
              <button type="button" class="view-toggle-btn ${eventsView === 'calendar' ? 'active' : ''}" data-events-view="calendar">Calendar</button>
            </div>
          </div>

          ${
            eventsView === 'calendar'
              ? `
            <div class="calendar-card">
              <div class="calendar-header">
                <button type="button" class="calendar-nav-btn" id="cal-prev" aria-label="Previous month">‹</button>
                <span class="calendar-month-label">${esc(monthLabel)}</span>
                <button type="button" class="calendar-nav-btn" id="cal-next" aria-label="Next month">›</button>
              </div>
              <div class="calendar-weekdays" style="margin-bottom:6px;">
                ${weekdays.map((w) => `<div class="calendar-weekday">${w}</div>`).join('')}
              </div>
              <div class="full-calendar-grid">
                ${fullCells}
              </div>
            </div>
          `
              : `
            <div class="events-layout">
              <div class="events-list">
                ${
                  selectedDateFilter
                    ? `<div style="display:flex;align-items:center;justify-content:space-between;background:var(--bg-sand);padding:10px 16px;border-radius:10px;">
                         <span style="font-weight:700;color:var(--navy);">Showing events for ${esc(formatFullDate(selectedDateFilter))}</span>
                         <button type="button" class="btn btn-secondary btn-sm" id="clear-date-filter">Show all events</button>
                       </div>`
                    : ''
                }
                ${
                  filteredEvents.length === 0
                    ? `<div class="surface-card"><p style="margin:0;color:var(--muted);">No upcoming events posted yet. Check back soon!</p></div>`
                    : filteredEvents
                        .map(
                          (ev) => `
                  <a href="/events/${encodeURIComponent(ev.id)}" class="event-row-card" data-link>
                    <div class="event-date-box">
                      <span class="event-date-month">${esc(getMonthShort(ev.date))}</span>
                      <span class="event-date-day">${esc(getDayPadded(ev.date))}</span>
                    </div>
                    <div class="event-row-info">
                      <h2 class="event-row-title">${esc(ev.title)}</h2>
                      <p class="event-row-meta">${esc(ev.startTime)}${ev.endTime ? ` – ${esc(ev.endTime)}` : ''} · ${esc(ev.location)}</p>
                      <p class="event-row-summary">${esc(ev.summary || '')}</p>
                    </div>
                    <svg class="event-chevron" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                  </a>
                `
                        )
                        .join('')
                }
              </div>

              <aside class="calendar-card">
                <div class="calendar-header">
                  <button type="button" class="calendar-nav-btn" id="cal-prev" aria-label="Previous month">‹</button>
                  <span class="calendar-month-label">${esc(monthLabel)}</span>
                  <button type="button" class="calendar-nav-btn" id="cal-next" aria-label="Next month">›</button>
                </div>
                <div class="calendar-weekdays">
                  ${weekdays.map((w) => `<div class="calendar-weekday">${w}</div>`).join('')}
                </div>
                <div class="calendar-days">
                  ${miniCells}
                </div>
                <div class="calendar-legend">
                  <span><span class="legend-dot"></span>Highlighted days have events</span>
                </div>
              </aside>
            </div>
          `
          }
        </div>
      </section>
    `;
  }

  function downloadICS(ev) {
    const dt = parseISODate(ev.date);
    if (!dt) return;
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    const cleanText = (t) => String(t || '').replace(/\n/g, '\\n').replace(/,/g, '\\,');

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Sewing Club at NAU//Events//EN',
      'BEGIN:VEVENT',
      `UID:${ev.id}@sewingclubnau`,
      `DTSTART;VALUE=DATE:${y}${m}${d}`,
      `SUMMARY:${cleanText(ev.title)}`,
      `LOCATION:${cleanText(ev.location)}`,
      `DESCRIPTION:${cleanText(`${ev.startTime || ''}${ev.endTime ? ' - ' + ev.endTime : ''}\n${ev.description || ev.summary || ''}`)}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ev.id || 'club-event'}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Calendar file (.ics) downloaded!', 'success');
  }

  function renderEventDetail(eventId) {
    syncChrome('events');
    const ev = (siteData.events || []).find((e) => e.id === eventId);
    if (!ev) {
      return `
        <section class="page-section">
          <div class="container">
            <h1 class="page-title">Event not found</h1>
            <p style="margin-top:20px;"><a href="/events" class="btn btn-primary" data-link>Back to Events</a></p>
          </div>
        </section>
      `;
    }

    const bringList = Array.isArray(ev.whatToBring) ? ev.whatToBring.filter(Boolean) : [];

    return `
      <section class="page-section-tight">
        <div class="container">
          <nav class="breadcrumbs" aria-label="Breadcrumb">
            <a href="/events" data-link>Events</a>
            <span>›</span>
            <span class="crumb-current">${esc(ev.title)}</span>
          </nav>

          <div class="event-detail-grid">
            <div style="display:flex;flex-direction:column;gap:22px;">
              ${ev.badge ? `<div><span class="badge badge-sand">${esc(ev.badge)}</span></div>` : ''}
              <h1 class="page-title" style="margin:0;">${esc(ev.title)}</h1>

              <div class="spec-card">
                <div class="spec-row"><span class="spec-label">Date</span><span class="spec-value">${esc(formatFullDate(ev.date))}</span></div>
                <div class="spec-row"><span class="spec-label">Time</span><span class="spec-value">${esc(ev.startTime)}${ev.endTime ? ` – ${esc(ev.endTime)}` : ''}</span></div>
                <div class="spec-row"><span class="spec-label">Location</span><span class="spec-value">${esc(ev.location)}</span></div>
                ${ev.cost ? `<div class="spec-row"><span class="spec-label">Cost</span><span class="spec-value">${esc(ev.cost)}</span></div>` : ''}
                ${ev.hostedBy ? `<div class="spec-row"><span class="spec-label">Hosted by</span><span class="spec-value">${esc(ev.hostedBy)}</span></div>` : ''}
              </div>

              <p style="font-size:17px;color:var(--muted);margin:0;">${esc(ev.description || ev.summary || '')}</p>

              ${
                bringList.length > 0
                  ? `
                <div>
                  <h2 style="font-size:18px;margin:0;color:var(--ink);">What to bring</h2>
                  <ul class="bring-list">
                    ${bringList.map((line) => `<li>${esc(line)}</li>`).join('')}
                  </ul>
                </div>
              `
                  : ''
              }

              <div class="item-actions-row">
                <button type="button" class="btn btn-primary" id="event-ics-btn">Add to calendar</button>
                ${
                  ev.externalLink
                    ? `<a href="${esc(safeUrl(ev.externalLink))}" target="_blank" rel="noopener noreferrer" class="btn btn-accent">${esc(ev.externalLinkLabel || 'Event Link')}</a>`
                    : ''
                }
                <a href="/events" class="btn btn-secondary" data-link>Back to events</a>
              </div>
            </div>

            <div class="event-detail-photo photo-box">
              ${photoMarkup(ev.image, ev.title, 'Event photo')}
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function renderConnect() {
    syncChrome('connect');
    const joinUrl = siteData.settings?.links?.joinClub || '#';

    return `
      <section class="page-section">
        <div class="container">
          <div class="page-header">
            <h1 class="page-title">Connect With Us</h1>
            <p class="page-subtitle">Follow us, join the club, or send the officers a message.</p>
          </div>

          <div style="margin-bottom:32px;">
            ${renderSocialCards()}
          </div>

          <div class="two-col-equal">
            <div class="surface-card">
              <h2 class="section-heading" style="margin-bottom:4px;">Join our Club</h2>
              <ul class="check-list">
                <li><span class="check-mark">✓</span>Free to join; open to all NAU students</li>
                <li><span class="check-mark">✓</span>Weekly meetings and beginner workshops</li>
                <li><span class="check-mark">✓</span>Access to club sewing machines</li>
                <li><span class="check-mark">✓</span>Help make and sell items at markets</li>
              </ul>
              <a href="${esc(safeUrl(joinUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
                Join the Club
              </a>
            </div>

            <form class="surface-card" id="contact-form">
              <h2 class="section-heading" style="margin-bottom:18px;">Contact Us</h2>
              <div class="form-field">
                <label class="form-label" for="contact-name">Name</label>
                <input type="text" id="contact-name" class="form-input" placeholder="Your name" required />
              </div>
              <div class="form-field">
                <label class="form-label" for="contact-email">Email</label>
                <input type="email" id="contact-email" class="form-input" placeholder="you@nau.edu" required />
              </div>
              <div class="form-field">
                <label class="form-label" for="contact-message">Message</label>
                <textarea id="contact-message" class="form-textarea" placeholder="How can we help?" required></textarea>
              </div>
              <button type="submit" class="btn btn-primary" id="contact-submit-btn">Send Message</button>
            </form>
          </div>
        </div>
      </section>
    `;
  }

  function renderAbout() {
    syncChrome('about');
    const a = siteData.about || {};
    const paragraphs = String(a.body || '')
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);
    const officers = Array.isArray(a.officers) ? a.officers : [];

    return `
      <section class="page-section">
        <div class="container">
          <div class="about-hero-grid">
            <div>
              <h1 class="page-title">${esc(a.heading || 'About Us')}</h1>
              <p class="page-subtitle" style="margin-bottom:24px;">${esc(a.subheading || '')}</p>
              <div class="about-body">
                ${paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}
              </div>
            </div>
            <div class="about-photo photo-box">
              ${photoMarkup(a.image, 'Sewing Club at NAU classroom machines', 'Club photo')}
            </div>
          </div>

          <div class="officers-band">
            <h2 class="section-heading section-heading-center">${esc(a.officersHeading || 'Who we are')}</h2>
            <div class="officers-grid">
              ${officers
                .map(
                  (off) => `
                <article class="officer-card">
                  <div class="photo-box">
                    ${photoMarkup(off.image, off.name)}
                  </div>
                  <div class="officer-card-body">
                    <h3 class="officer-name">${esc(off.name)}</h3>
                    ${off.role ? `<div class="officer-role">${esc(off.role)}</div>` : ''}
                    ${off.bio ? `<p class="officer-bio">${esc(off.bio)}</p>` : ''}
                  </div>
                </article>
              `
                )
                .join('')}
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function renderFAQ() {
    syncChrome('faq');
    const sections = siteData.faqSections || [];

    return `
      <section class="page-section">
        <div class="container">
          <div class="page-header">
            <h1 class="page-title">Frequently Asked Questions</h1>
            <p class="page-subtitle">Quick answers about joining, club sewing machines, workshops, and handmade orders.</p>
          </div>

          <div class="faq-sections">
            ${
              sections.length === 0
                ? `<div class="surface-card"><p style="margin:0;color:var(--muted);">No FAQ sections have been added yet.</p></div>`
                : sections
                    .map(
                      (sec) => `
                <section class="faq-section-block">
                  <div class="faq-section-header">
                    <h2>${esc(sec.title)}</h2>
                    ${sec.description ? `<p>${esc(sec.description)}</p>` : ''}
                  </div>
                  ${(sec.items || [])
                    .map(
                      (qa, idx) => `
                    <details class="faq-item" ${idx === 0 ? 'open' : ''}>
                      <summary>${esc(qa.question)}</summary>
                      <div class="faq-answer">${esc(qa.answer).replace(/\n/g, '<br/>')}</div>
                    </details>
                  `
                    )
                    .join('')}
                </section>
              `
                    )
                    .join('')
            }
          </div>

          <div class="cta-banner" style="max-width:880px;">
            <div>
              <h3>Still have a question?</h3>
              <p>Reach out to the officers on Discord or send us a message directly.</p>
            </div>
            <a href="/connect" class="btn btn-accent" data-link>Contact the Club</a>
          </div>
        </div>
      </section>
    `;
  }

  // =========================================================================
  // Event Binding per Route
  // =========================================================================
  function bindPageEvents(route, param) {
    // Shop filters
    document.getElementById('shop-category-filter')?.addEventListener('change', (e) => {
      shopCategory = e.target.value;
      renderRoute();
    });
    document.getElementById('shop-sort-filter')?.addEventListener('change', (e) => {
      shopSort = e.target.value;
      renderRoute();
    });

    // Creations filter
    document.getElementById('creations-category-filter')?.addEventListener('change', (e) => {
      creationsCategory = e.target.value;
      renderRoute();
    });

    // Item detail interactions
    if (route === 'item' && param) {
      const item = (siteData.shopItems || []).find((i) => i.id === param);
      if (item) {
        const images = item.images && item.images.length > 0 ? item.images : ['', '', '', ''];
        let selectedOption = (item.options && item.options[0]) || '';

        document.querySelectorAll('.item-thumb').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.thumbIdx);
            document.querySelectorAll('.item-thumb').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            const mainEl = document.getElementById('item-main-photo');
            if (mainEl) mainEl.innerHTML = photoMarkup(images[idx], item.title, 'Main product photo');
          });
        });

        document.querySelectorAll('#item-option-pills .option-pill').forEach((btn) => {
          btn.addEventListener('click', () => {
            selectedOption = btn.dataset.opt || '';
            document.querySelectorAll('#item-option-pills .option-pill').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
          });
        });

        document.getElementById('add-to-cart-btn')?.addEventListener('click', () => {
          const noteEl = document.getElementById('item-custom-note');
          const note = noteEl ? noteEl.value.trim() : '';
          addToCart(item, selectedOption, note);
        });
      }
    }

    // Events page interactions
    document.querySelectorAll('[data-events-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        eventsView = btn.dataset.eventsView;
        renderRoute();
      });
    });

    document.getElementById('cal-prev')?.addEventListener('click', () => {
      calMonth--;
      if (calMonth < 0) {
        calMonth = 11;
        calYear--;
      }
      renderRoute();
    });

    document.getElementById('cal-next')?.addEventListener('click', () => {
      calMonth++;
      if (calMonth > 11) {
        calMonth = 0;
        calYear++;
      }
      renderRoute();
    });

    document.querySelectorAll('[data-cal-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const clicked = btn.dataset.calDate;
        selectedDateFilter = selectedDateFilter === clicked ? null : clicked;
        renderRoute();
      });
    });

    document.getElementById('clear-date-filter')?.addEventListener('click', () => {
      selectedDateFilter = null;
      renderRoute();
    });

    // Event detail ICS download
    if (route === 'event' && param) {
      const ev = (siteData.events || []).find((e) => e.id === param);
      if (ev) {
        document.getElementById('event-ics-btn')?.addEventListener('click', () => downloadICS(ev));
      }
    }

    // Contact form submit
    document.getElementById('contact-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('contact-submit-btn');
      const payload = {
        name: document.getElementById('contact-name').value.trim(),
        email: document.getElementById('contact-email').value.trim(),
        message: document.getElementById('contact-message').value.trim(),
      };
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Sending…';
      }
      try {
        const res = await fetch('/api/submit/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error('API unavailable');
        showToast('Message sent! An officer will reply soon.', 'success');
        e.target.reset();
      } catch {
        // Local fallback storage so demo/preview still works seamlessly
        saveLocalSubmission('contact', payload);
        showToast('Message saved locally (connect Cloudflare D1 for live inbox).', 'success');
        e.target.reset();
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Send Message';
        }
      }
    });

    // Custom order form submit
    document.getElementById('custom-order-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('custom-submit-btn');
      const payload = {
        basedOn: document.getElementById('custom-based-on').value,
        name: document.getElementById('custom-name').value.trim(),
        email: document.getElementById('custom-email').value.trim(),
        details: document.getElementById('custom-details').value.trim(),
        budget: document.getElementById('custom-budget').value,
        neededBy: document.getElementById('custom-needed-by').value,
      };
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Sending…';
      }
      try {
        const res = await fetch('/api/submit/custom-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) throw new Error('API unavailable');
        showToast('Custom request sent! We will review it at our next meeting.', 'success');
        e.target.reset();
      } catch {
        saveLocalSubmission('custom_order', payload);
        showToast('Custom request saved locally (connect Cloudflare D1 for live inbox).', 'success');
        e.target.reset();
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Send Request';
        }
      }
    });
  }

  function saveLocalSubmission(type, data) {
    try {
      const list = JSON.parse(localStorage.getItem(LOCAL_SUBS_KEY) || '[]');
      list.unshift({
        id: `local-${Date.now()}`,
        type,
        name: data.name,
        email: data.email,
        payload: data,
        status: 'new',
        createdAt: new Date().toISOString(),
      });
      localStorage.setItem(LOCAL_SUBS_KEY, JSON.stringify(list));
    } catch {}
  }

  // =========================================================================
  // Router
  // =========================================================================
  function navigate(path) {
    window.history.pushState({}, '', path);
    document.getElementById('mobile-nav')?.classList.add('hidden');
    window.scrollTo({ top: 0, behavior: 'instant' });
    renderRoute();
  }

  function renderRoute() {
    const app = document.getElementById('app');
    if (!app) return;

    const url = new URL(window.location.href);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const params = url.searchParams;

    let route = 'home';
    let param = '';
    let html = '';

    if (pathname === '/' || pathname === '/index.html') {
      route = 'home';
      html = renderHome();
    } else if (pathname === '/creations') {
      route = 'creations';
      html = renderCreations();
    } else if (pathname === '/shop') {
      route = 'shop';
      html = renderShop();
    } else if (pathname.startsWith('/shop/')) {
      route = 'item';
      param = decodeURIComponent(pathname.slice(6));
      html = renderItemDetail(param);
    } else if (pathname === '/custom') {
      route = 'custom';
      html = renderCustomOrder(params);
    } else if (pathname === '/events') {
      route = 'events';
      html = renderEvents();
    } else if (pathname.startsWith('/events/')) {
      route = 'event';
      param = decodeURIComponent(pathname.slice(8));
      html = renderEventDetail(param);
    } else if (pathname === '/connect') {
      route = 'connect';
      html = renderConnect();
    } else if (pathname === '/about') {
      route = 'about';
      html = renderAbout();
    } else if (pathname === '/faq') {
      route = 'faq';
      html = renderFAQ();
    } else {
      route = 'home';
      html = renderHome();
    }

    app.innerHTML = html;
    bindPageEvents(route, param);
  }

  // =========================================================================
  // Global Listeners & Bootstrap
  // =========================================================================
  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-link]');
    if (!link) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link.target === '_blank') return;
    e.preventDefault();
    navigate(link.getAttribute('href'));
  });

  window.addEventListener('popstate', renderRoute);

  document.getElementById('cart-trigger')?.addEventListener('click', openCartDrawer);
  document.getElementById('cart-close-btn')?.addEventListener('click', closeCartDrawer);
  document.getElementById('cart-backdrop')?.addEventListener('click', closeCartDrawer);

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
    const nav = document.getElementById('mobile-nav');
    const btn = document.getElementById('mobile-menu-btn');
    if (!nav) return;
    const isHidden = nav.classList.toggle('hidden');
    btn?.setAttribute('aria-expanded', String(!isHidden));
  });

  (async function init() {
    await loadSiteData();
    updateCartBadge();
    renderRoute();

    const params = new URLSearchParams(window.location.search);
    if (params.get('checkout') === 'success') {
      cart = [];
      saveCart();
      showToast('Thank you for your order! Your payment was confirmed.', 'success');
    } else if (params.get('checkout') === 'cancelled') {
      showToast('Checkout was cancelled — your items are still in your cart.', 'info');
    }
  })();
})();
