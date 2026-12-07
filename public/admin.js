// Sewing Club at NAU — Non-Technical Officer Admin CMS
// Supports live Cloudflare Pages D1 backend + automatic local preview fallback.

(function () {
  const LOCAL_DATA_KEY = 'scn_site_data_v1';
  const LOCAL_SUBS_KEY = 'scn_submissions_v1';
  const DEMO_PASSWORD = 'nau-sewing-admin';

  let mode = 'checking'; // 'live' | 'local'
  let siteData = structuredClone(window.SCN_DEFAULT_DATA);
  let submissions = [];
  let currentTab = 'events';
  let hasUnsavedChanges = false;

  const TAB_META = {
    events: {
      title: 'Events & Calendar',
      desc: 'Add, edit, or remove upcoming meetings, workshops, and markets.',
    },
    shop: {
      title: 'Shop Items',
      desc: 'Manage items for sale, photos, color/custom options, and Square/Stripe links.',
    },
    creations: {
      title: 'Creations Gallery',
      desc: 'Showcase past club projects that visitors can request as custom orders.',
    },
    faq: {
      title: 'FAQ Sections',
      desc: 'Create and edit FAQ categories and the questions & answers inside each section.',
    },
    about: {
      title: 'About & Officers',
      desc: 'Edit the club story, classroom photo, and officer cards.',
    },
    links: {
      title: 'Site Links & Settings',
      desc: 'Update Discord, Instagram, Facebook, Email, Join Club URL, and checkout note.',
    },
    inbox: {
      title: 'Inbox (Messages & Custom Requests)',
      desc: 'Review messages from the Contact Us form and incoming Custom Order Requests.',
    },
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function slugify(str) {
    return (
      String(str || 'item')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `item-${Date.now()}`
    );
  }

  function showToast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  function markDirty() {
    hasUnsavedChanges = true;
    document.getElementById('unsaved-pill')?.classList.remove('hidden');
  }

  function clearDirty() {
    hasUnsavedChanges = false;
    document.getElementById('unsaved-pill')?.classList.add('hidden');
  }

  // Client-side image compression so officers can upload photos directly from phone/laptop
  // without needing an external image host or paid bucket.
  function compressImageFile(file, maxWidth = 900, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image'));
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width);
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // =========================================================================
  // Auth & Initialization
  // =========================================================================
  async function checkSession() {
    const noticeEl = document.getElementById('login-mode-note');
    try {
      const res = await fetch('/api/admin/session', { cache: 'no-store' });
      if (!res.ok) throw new Error('No API');
      const json = await res.json();
      if (json.configured && json.dbBound) {
        mode = 'live';
        if (json.authenticated) {
          await enterDashboard();
          return;
        }
      } else {
        mode = 'local';
        if (noticeEl) {
          noticeEl.classList.remove('hidden');
          noticeEl.innerHTML =
            '<strong>Local / Setup Mode:</strong> Cloudflare D1 or <code>ADMIN_PASSWORD</code> is not configured yet. Sign in with demo password <code>nau-sewing-admin</code> to test edits locally.';
        }
      }
    } catch {
      mode = 'local';
      if (noticeEl) {
        noticeEl.classList.remove('hidden');
        noticeEl.innerHTML =
          '<strong>Local Preview Mode:</strong> Sign in with demo password <code>nau-sewing-admin</code>. Changes save in your browser until deployed to Cloudflare Pages with D1.';
      }
    }
  }

  async function enterDashboard() {
    document.getElementById('login-screen')?.classList.add('hidden');
    document.getElementById('admin-shell')?.classList.remove('hidden');
    const badge = document.getElementById('storage-mode-badge');
    if (badge) badge.textContent = mode === 'live' ? 'Cloudflare D1 Live' : 'Local Preview Mode';

    await loadAdminData();
    renderCurrentTab();
  }

  async function loadAdminData() {
    if (mode === 'live') {
      try {
        const res = await fetch('/api/content', { cache: 'no-store' });
        const json = await res.json();
        if (json.content) {
          siteData = { ...structuredClone(window.SCN_DEFAULT_DATA), ...json.content };
        }
      } catch {}
      try {
        const subRes = await fetch('/api/admin/submissions', { cache: 'no-store' });
        const subJson = await subRes.json();
        submissions = subJson.submissions || [];
      } catch {
        submissions = [];
      }
    } else {
      try {
        const localRaw = localStorage.getItem(LOCAL_DATA_KEY);
        if (localRaw) siteData = { ...structuredClone(window.SCN_DEFAULT_DATA), ...JSON.parse(localRaw) };
      } catch {}
      try {
        submissions = JSON.parse(localStorage.getItem(LOCAL_SUBS_KEY) || '[]');
      } catch {
        submissions = [];
      }
    }
    updateInboxBadge();
  }

  function updateInboxBadge() {
    const newCount = submissions.filter((s) => s.status === 'new').length;
    const pill = document.getElementById('inbox-count-pill');
    if (!pill) return;
    if (newCount > 0) {
      pill.textContent = String(newCount);
      pill.classList.remove('hidden');
    } else {
      pill.classList.add('hidden');
    }
  }

  async function saveAllChanges() {
    const btn = document.getElementById('save-all-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Saving…';
    }
    try {
      if (mode === 'live') {
        const res = await fetch('/api/admin/content', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(siteData),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Save failed');
        showToast('Changes published to the live website!', 'success');
      } else {
        localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(siteData));
        showToast('Saved locally! Open the site in this browser to see your edits.', 'success');
      }
      clearDirty();
    } catch (err) {
      showToast(err.message || 'Could not save changes.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Save & Publish';
      }
    }
  }

  // =========================================================================
  // Tab Renderers
  // =========================================================================
  function renderCurrentTab() {
    const meta = TAB_META[currentTab];
    document.getElementById('admin-tab-title').textContent = meta.title;
    document.getElementById('admin-tab-desc').textContent = meta.desc;
    document.querySelectorAll('.admin-nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === currentTab);
    });

    const container = document.getElementById('admin-content');
    if (!container) return;

    if (currentTab === 'events') renderEventsEditor(container);
    else if (currentTab === 'shop') renderShopEditor(container);
    else if (currentTab === 'creations') renderCreationsEditor(container);
    else if (currentTab === 'faq') renderFaqEditor(container);
    else if (currentTab === 'about') renderAboutEditor(container);
    else if (currentTab === 'links') renderLinksEditor(container);
    else if (currentTab === 'inbox') renderInbox(container);
  }

  // 1. EVENTS EDITOR
  function renderEventsEditor(container) {
    const events = siteData.events || [];
    container.innerHTML = `
      <div class="admin-toolbar">
        <span style="color:var(--muted);font-weight:600;">${events.length} event(s)</span>
        <button type="button" class="btn btn-accent btn-sm" id="add-event-btn">+ Add Event</button>
      </div>
      ${events
        .map(
          (ev, idx) => `
        <div class="editor-card" data-event-idx="${idx}">
          <div class="editor-card-header">
            <h3 class="editor-card-title">${esc(ev.title || 'Untitled Event')}</h3>
            <div class="editor-card-actions">
              <button type="button" class="btn btn-danger btn-sm" data-del-event="${idx}">Delete</button>
            </div>
          </div>

          <div class="editor-grid-2">
            <div class="form-field">
              <label class="form-label">Event Title</label>
              <input class="form-input" data-ev-field="title" value="${esc(ev.title)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Top Badge Text</label>
              <input class="form-input" data-ev-field="badge" value="${esc(ev.badge)}" placeholder="FREE · NO SIGN-UP NEEDED" />
            </div>
          </div>

          <div class="editor-grid-3">
            <div class="form-field">
              <label class="form-label">Date</label>
              <input type="date" class="form-input" data-ev-field="date" value="${esc(ev.date)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Start Time</label>
              <input class="form-input" data-ev-field="startTime" value="${esc(ev.startTime)}" placeholder="4:00 PM" />
            </div>
            <div class="form-field">
              <label class="form-label">End Time</label>
              <input class="form-input" data-ev-field="endTime" value="${esc(ev.endTime)}" placeholder="5:30 PM" />
            </div>
          </div>

          <div class="editor-grid-3">
            <div class="form-field">
              <label class="form-label">Location</label>
              <input class="form-input" data-ev-field="location" value="${esc(ev.location)}" placeholder="Du Bois Center, Room 120" />
            </div>
            <div class="form-field">
              <label class="form-label">Cost</label>
              <input class="form-input" data-ev-field="cost" value="${esc(ev.cost)}" placeholder="Free – all supplies provided" />
            </div>
            <div class="form-field">
              <label class="form-label">Hosted By</label>
              <input class="form-input" data-ev-field="hostedBy" value="${esc(ev.hostedBy)}" placeholder="Sewing Club officers" />
            </div>
          </div>

          <div class="form-field">
            <label class="form-label">Short Summary (shown on Events list)</label>
            <input class="form-input" data-ev-field="summary" value="${esc(ev.summary)}" />
          </div>

          <div class="form-field">
            <label class="form-label">Full Description</label>
            <textarea class="form-textarea" style="min-height:84px;" data-ev-field="description">${esc(ev.description)}</textarea>
          </div>

          <div class="form-field">
            <label class="form-label">What to bring (one bullet per line)</label>
            <textarea class="form-textarea" style="min-height:76px;" data-ev-bring>${esc((ev.whatToBring || []).join('\n'))}</textarea>
          </div>

          <div class="editor-grid-2">
            <div class="form-field">
              <label class="form-label">Optional External Link URL (RSVP, Map, Form)</label>
              <input class="form-input" data-ev-field="externalLink" value="${esc(ev.externalLink)}" placeholder="https://..." />
            </div>
            <div class="form-field">
              <label class="form-label">External Link Button Label</label>
              <input class="form-input" data-ev-field="externalLinkLabel" value="${esc(ev.externalLinkLabel)}" placeholder="RSVP / More Info" />
            </div>
          </div>

          <div class="form-field" style="margin-bottom:0;">
            <label class="form-label">Event Photo</label>
            <div class="photo-upload-row">
              <div class="photo-preview-sm">
                ${ev.image ? `<img src="${esc(ev.image)}" alt="" />` : 'No photo'}
              </div>
              <input type="file" accept="image/*" data-ev-upload="${idx}" />
              <input class="form-input" style="flex:1;min-width:200px;" data-ev-field="image" value="${esc(ev.image)}" placeholder="Or paste image URL" />
            </div>
          </div>
        </div>
      `
        )
        .join('')}
    `;

    document.getElementById('add-event-btn')?.addEventListener('click', () => {
      siteData.events.unshift({
        id: `event-${Date.now()}`,
        title: 'New Club Event',
        date: new Date().toISOString().slice(0, 10),
        startTime: '5:00 PM',
        endTime: '6:30 PM',
        location: 'Du Bois Center, Room 120',
        cost: 'Free – all supplies provided',
        hostedBy: 'Sewing Club officers',
        badge: 'FREE · OPEN TO ALL',
        summary: 'Join us for sewing and crafts!',
        description: '',
        whatToBring: ['Nothing needed — supplies provided'],
        externalLink: '',
        externalLinkLabel: 'RSVP / More Info',
        image: '',
      });
      markDirty();
      renderEventsEditor(container);
    });

    container.querySelectorAll('[data-del-event]').forEach((btn) => {
      btn.addEventListener('click', () => {
        siteData.events.splice(Number(btn.dataset.delEvent), 1);
        markDirty();
        renderEventsEditor(container);
      });
    });

    container.querySelectorAll('.editor-card').forEach((card) => {
      const idx = Number(card.dataset.eventIdx);
      card.querySelectorAll('[data-ev-field]').forEach((input) => {
        input.addEventListener('input', () => {
          const field = input.dataset.evField;
          siteData.events[idx][field] = input.value;
          if (field === 'title') {
            card.querySelector('.editor-card-title').textContent = input.value || 'Untitled Event';
            siteData.events[idx].id = slugify(input.value);
          }
          markDirty();
        });
      });

      card.querySelector('[data-ev-bring]')?.addEventListener('input', (e) => {
        siteData.events[idx].whatToBring = e.target.value
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        markDirty();
      });

      card.querySelector(`[data-ev-upload="${idx}"]`)?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          siteData.events[idx].image = await compressImageFile(file);
          markDirty();
          renderEventsEditor(container);
          showToast('Event photo added (click Save & Publish)', 'success');
        } catch {
          showToast('Could not process image file.', 'error');
        }
      });
    });
  }

  // 2. SHOP ITEMS EDITOR
  function renderShopEditor(container) {
    const items = siteData.shopItems || [];
    container.innerHTML = `
      <div class="admin-toolbar">
        <span style="color:var(--muted);font-weight:600;">${items.length} shop item(s)</span>
        <button type="button" class="btn btn-accent btn-sm" id="add-shop-btn">+ Add Shop Item</button>
      </div>
      ${items
        .map(
          (item, idx) => `
        <div class="editor-card" data-shop-idx="${idx}">
          <div class="editor-card-header">
            <h3 class="editor-card-title">${esc(item.title || 'Untitled Item')} — $${Number(item.price || 0)}</h3>
            <button type="button" class="btn btn-danger btn-sm" data-del-shop="${idx}">Delete</button>
          </div>

          <div class="editor-grid-3">
            <div class="form-field">
              <label class="form-label">Item Name</label>
              <input class="form-input" data-shop-field="title" value="${esc(item.title)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Price (USD)</label>
              <input type="number" step="0.01" min="0" class="form-input" data-shop-field="price" value="${esc(item.price)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Category</label>
              <input class="form-input" data-shop-field="category" value="${esc(item.category)}" placeholder="Bags, Apparel, Accessories..." />
            </div>
          </div>

          <div class="editor-grid-2">
            <div class="form-field">
              <label class="form-label">Availability Status</label>
              <select class="form-select" data-shop-field="status">
                ${['Available', 'Only 1 left', 'Low stock', 'Made to order', 'Sold Out']
                  .map((st) => `<option value="${st}" ${item.status === st ? 'selected' : ''}>${st}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-field">
              <label class="form-label">Direct Square / Stripe Payment Link (optional)</label>
              <input class="form-input" data-shop-field="paymentLink" value="${esc(item.paymentLink)}" placeholder="https://square.link/... or https://buy.stripe.com/..." />
            </div>
          </div>

          <label class="checkbox-row">
            <input type="checkbox" data-shop-check="featured" ${item.featured ? 'checked' : ''} />
            <span>Feature this item on the Homepage</span>
          </label>

          <div class="form-field">
            <label class="form-label">Short Specs Line (shown on Shop card)</label>
            <input class="form-input" data-shop-field="shortSpecs" value="${esc(item.shortSpecs)}" placeholder="Cotton canvas · 14 × 16 in" />
          </div>

          <div class="form-field">
            <label class="form-label">Description</label>
            <textarea class="form-textarea" style="min-height:80px;" data-shop-field="description">${esc(item.description)}</textarea>
          </div>

          <div class="editor-grid-2">
            <div class="form-field">
              <label class="form-label">Materials</label>
              <input class="form-input" data-shop-field="materials" value="${esc(item.materials)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Size</label>
              <input class="form-input" data-shop-field="size" value="${esc(item.size)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Made By</label>
              <input class="form-input" data-shop-field="madeBy" value="${esc(item.madeBy)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Care Instructions</label>
              <input class="form-input" data-shop-field="care" value="${esc(item.care)}" />
            </div>
          </div>

          <div class="editor-grid-2">
            <div class="form-field">
              <label class="form-label">Custom Option Label (e.g. Color, Size, Fabric)</label>
              <input class="form-input" data-shop-field="optionLabel" value="${esc(item.optionLabel || 'Color')}" />
            </div>
            <div class="form-field">
              <label class="form-label">Customer Choices (comma-separated)</label>
              <input class="form-input" data-shop-options value="${esc((item.options || []).join(', '))}" placeholder="Natural, Navy, Floral" />
            </div>
          </div>

          <label class="checkbox-row">
            <input type="checkbox" data-shop-check="allowCustomNote" ${item.allowCustomNote ? 'checked' : ''} />
            <span>Allow customer to type a custom note before adding to cart</span>
          </label>

          <div class="form-field" style="margin-bottom:0;">
            <label class="form-label">Product Photos (first photo is the main photo)</label>
            <div class="gallery-thumbs-admin">
              ${(item.images || [])
                .map(
                  (img, imgIdx) => `
                <div class="gallery-thumb-item">
                  <img src="${esc(img)}" alt="" />
                  <button type="button" class="gallery-thumb-del" data-del-shop-img="${idx}:${imgIdx}" title="Remove photo">✕</button>
                </div>
              `
                )
                .join('')}
            </div>
            <div class="photo-upload-row">
              <input type="file" accept="image/*" multiple data-shop-upload="${idx}" />
            </div>
          </div>
        </div>
      `
        )
        .join('')}
    `;

    document.getElementById('add-shop-btn')?.addEventListener('click', () => {
      siteData.shopItems.unshift({
        id: `item-${Date.now()}`,
        title: 'New Handmade Item',
        shortTitle: 'New Item',
        price: 15,
        category: 'Bags',
        status: 'Available',
        featured: false,
        shortSpecs: 'Handmade cotton',
        description: '',
        materials: '100% cotton',
        size: '',
        madeBy: 'Club member',
        care: 'Machine wash cold',
        optionLabel: 'Color',
        options: ['Natural', 'Navy'],
        allowCustomNote: true,
        customNotePlaceholder: 'Optional note for officers',
        paymentLink: '',
        images: [],
        createdAt: new Date().toISOString().slice(0, 10),
      });
      markDirty();
      renderShopEditor(container);
    });

    container.querySelectorAll('[data-del-shop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        siteData.shopItems.splice(Number(btn.dataset.delShop), 1);
        markDirty();
        renderShopEditor(container);
      });
    });

    container.querySelectorAll('[data-del-shop-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [itemIdx, imgIdx] = btn.dataset.delShopImg.split(':').map(Number);
        siteData.shopItems[itemIdx].images.splice(imgIdx, 1);
        markDirty();
        renderShopEditor(container);
      });
    });

    container.querySelectorAll('.editor-card').forEach((card) => {
      const idx = Number(card.dataset.shopIdx);
      card.querySelectorAll('[data-shop-field]').forEach((input) => {
        const eventName = input.tagName === 'SELECT' ? 'change' : 'input';
        input.addEventListener(eventName, () => {
          const field = input.dataset.shopField;
          siteData.shopItems[idx][field] = field === 'price' ? Number(input.value) || 0 : input.value;
          if (field === 'title') {
            siteData.shopItems[idx].shortTitle = input.value;
          }
          if (field === 'title' || field === 'price') {
            card.querySelector('.editor-card-title').textContent = `${siteData.shopItems[idx].title || 'Untitled Item'} — $${Number(siteData.shopItems[idx].price || 0)}`;
          }
          markDirty();
        });
      });

      card.querySelectorAll('[data-shop-check]').forEach((chk) => {
        chk.addEventListener('change', () => {
          siteData.shopItems[idx][chk.dataset.shopCheck] = chk.checked;
          markDirty();
        });
      });

      card.querySelector('[data-shop-options]')?.addEventListener('input', (e) => {
        siteData.shopItems[idx].options = e.target.value
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean);
        markDirty();
      });

      card.querySelector(`[data-shop-upload="${idx}"]`)?.addEventListener('change', async (e) => {
        const files = [...(e.target.files || [])];
        if (!files.length) return;
        if (!Array.isArray(siteData.shopItems[idx].images)) siteData.shopItems[idx].images = [];
        for (const f of files) {
          try {
            const url = await compressImageFile(f);
            siteData.shopItems[idx].images.push(url);
          } catch {}
        }
        markDirty();
        renderShopEditor(container);
        showToast(`Added ${files.length} photo(s)`, 'success');
      });
    });
  }

  // 3. CREATIONS GALLERY EDITOR
  function renderCreationsEditor(container) {
    const creations = siteData.creations || [];
    container.innerHTML = `
      <div class="admin-toolbar">
        <span style="color:var(--muted);font-weight:600;">${creations.length} gallery project(s)</span>
        <button type="button" class="btn btn-accent btn-sm" id="add-creation-btn">+ Add Creation</button>
      </div>
      ${creations
        .map(
          (c, idx) => `
        <div class="editor-card" data-cr-idx="${idx}">
          <div class="editor-card-header">
            <h3 class="editor-card-title">${esc(c.title || 'Untitled Creation')}</h3>
            <button type="button" class="btn btn-danger btn-sm" data-del-cr="${idx}">Delete</button>
          </div>
          <div class="editor-grid-2">
            <div class="form-field">
              <label class="form-label">Project Title</label>
              <input class="form-input" data-cr-field="title" value="${esc(c.title)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Category</label>
              <input class="form-input" data-cr-field="category" value="${esc(c.category)}" placeholder="Bags, Apparel, Plushies..." />
            </div>
          </div>
          <div class="form-field">
            <label class="form-label">Short Caption</label>
            <input class="form-input" data-cr-field="caption" value="${esc(c.caption)}" />
          </div>
          <div class="form-field" style="margin-bottom:0;">
            <label class="form-label">Photo</label>
            <div class="photo-upload-row">
              <div class="photo-preview-sm">
                ${c.image ? `<img src="${esc(c.image)}" alt="" />` : 'No photo'}
              </div>
              <input type="file" accept="image/*" data-cr-upload="${idx}" />
              <input class="form-input" style="flex:1;min-width:200px;" data-cr-field="image" value="${esc(c.image)}" placeholder="Or paste image URL" />
            </div>
          </div>
        </div>
      `
        )
        .join('')}
    `;

    document.getElementById('add-creation-btn')?.addEventListener('click', () => {
      siteData.creations.unshift({
        id: `creation-${Date.now()}`,
        title: 'New Club Creation',
        category: 'Bags',
        caption: '',
        image: '',
      });
      markDirty();
      renderCreationsEditor(container);
    });

    container.querySelectorAll('[data-del-cr]').forEach((btn) => {
      btn.addEventListener('click', () => {
        siteData.creations.splice(Number(btn.dataset.delCr), 1);
        markDirty();
        renderCreationsEditor(container);
      });
    });

    container.querySelectorAll('.editor-card').forEach((card) => {
      const idx = Number(card.dataset.crIdx);
      card.querySelectorAll('[data-cr-field]').forEach((input) => {
        input.addEventListener('input', () => {
          siteData.creations[idx][input.dataset.crField] = input.value;
          if (input.dataset.crField === 'title') {
            card.querySelector('.editor-card-title').textContent = input.value || 'Untitled Creation';
          }
          markDirty();
        });
      });

      card.querySelector(`[data-cr-upload="${idx}"]`)?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          siteData.creations[idx].image = await compressImageFile(file);
          markDirty();
          renderCreationsEditor(container);
          showToast('Creation photo uploaded', 'success');
        } catch {
          showToast('Could not read image.', 'error');
        }
      });
    });
  }

  // 4. FAQ SECTIONS EDITOR (Every section & Q&A editable!)
  function renderFaqEditor(container) {
    const sections = siteData.faqSections || [];
    container.innerHTML = `
      <div class="admin-toolbar">
        <span style="color:var(--muted);font-weight:600;">${sections.length} FAQ section(s)</span>
        <button type="button" class="btn btn-accent btn-sm" id="add-faq-section-btn">+ Add FAQ Section</button>
      </div>
      ${sections
        .map(
          (sec, sIdx) => `
        <div class="editor-card" data-faq-sec="${sIdx}">
          <div class="editor-card-header">
            <h3 class="editor-card-title">${esc(sec.title || 'Untitled Section')}</h3>
            <div class="editor-card-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-add-qa="${sIdx}">+ Add Question</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-faq-sec="${sIdx}">Delete Section</button>
            </div>
          </div>

          <div class="editor-grid-2">
            <div class="form-field">
              <label class="form-label">Section Heading</label>
              <input class="form-input" data-sec-field="title" value="${esc(sec.title)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Section Subtitle (optional)</label>
              <input class="form-input" data-sec-field="description" value="${esc(sec.description || '')}" />
            </div>
          </div>

          ${(sec.items || [])
            .map(
              (qa, qIdx) => `
            <div class="qa-box" data-qa-idx="${qIdx}">
              <div class="qa-box-top">
                <strong style="color:var(--navy);font-size:14px;">Question ${qIdx + 1}</strong>
                <button type="button" class="btn btn-danger btn-sm" style="padding:5px 12px;font-size:12px;" data-del-qa="${sIdx}:${qIdx}">Remove</button>
              </div>
              <div class="form-field" style="margin-bottom:10px;">
                <input class="form-input" data-qa-field="question" value="${esc(qa.question)}" placeholder="Question..." />
              </div>
              <div class="form-field" style="margin-bottom:0;">
                <textarea class="form-textarea" style="min-height:72px;" data-qa-field="answer" placeholder="Answer...">${esc(qa.answer)}</textarea>
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `
        )
        .join('')}
    `;

    document.getElementById('add-faq-section-btn')?.addEventListener('click', () => {
      if (!Array.isArray(siteData.faqSections)) siteData.faqSections = [];
      siteData.faqSections.push({
        id: `faq-sec-${Date.now()}`,
        title: 'New FAQ Section',
        description: '',
        items: [{ id: `qa-${Date.now()}`, question: 'New question?', answer: 'Write your answer here.' }],
      });
      markDirty();
      renderFaqEditor(container);
    });

    container.querySelectorAll('[data-del-faq-sec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        siteData.faqSections.splice(Number(btn.dataset.delFaqSec), 1);
        markDirty();
        renderFaqEditor(container);
      });
    });

    container.querySelectorAll('[data-add-qa]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sIdx = Number(btn.dataset.addQa);
        siteData.faqSections[sIdx].items.push({
          id: `qa-${Date.now()}`,
          question: '',
          answer: '',
        });
        markDirty();
        renderFaqEditor(container);
      });
    });

    container.querySelectorAll('[data-del-qa]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [sIdx, qIdx] = btn.dataset.delQa.split(':').map(Number);
        siteData.faqSections[sIdx].items.splice(qIdx, 1);
        markDirty();
        renderFaqEditor(container);
      });
    });

    container.querySelectorAll('[data-faq-sec]').forEach((card) => {
      const sIdx = Number(card.dataset.faqSec);
      card.querySelectorAll('[data-sec-field]').forEach((input) => {
        input.addEventListener('input', () => {
          siteData.faqSections[sIdx][input.dataset.secField] = input.value;
          if (input.dataset.secField === 'title') {
            card.querySelector('.editor-card-title').textContent = input.value || 'Untitled Section';
          }
          markDirty();
        });
      });

      card.querySelectorAll('.qa-box').forEach((box) => {
        const qIdx = Number(box.dataset.qaIdx);
        box.querySelectorAll('[data-qa-field]').forEach((input) => {
          input.addEventListener('input', () => {
            siteData.faqSections[sIdx].items[qIdx][input.dataset.qaField] = input.value;
            markDirty();
          });
        });
      });
    });
  }

  // 5. ABOUT & OFFICERS EDITOR
  function renderAboutEditor(container) {
    const a = siteData.about || { officers: [] };
    container.innerHTML = `
      <div class="editor-card">
        <div class="editor-card-header">
          <h3 class="editor-card-title">About Page Story</h3>
        </div>
        <div class="editor-grid-2">
          <div class="form-field">
            <label class="form-label">Heading</label>
            <input class="form-input" id="about-heading" value="${esc(a.heading)}" />
          </div>
          <div class="form-field">
            <label class="form-label">Subheading</label>
            <input class="form-input" id="about-subheading" value="${esc(a.subheading)}" />
          </div>
        </div>
        <div class="form-field">
          <label class="form-label">About Text (separate paragraphs with a blank line)</label>
          <textarea class="form-textarea" style="min-height:150px;" id="about-body">${esc(a.body)}</textarea>
        </div>
        <div class="form-field" style="margin-bottom:0;">
          <label class="form-label">Club Photo</label>
          <div class="photo-upload-row">
            <div class="photo-preview-sm">
              ${a.image ? `<img src="${esc(a.image)}" alt="" />` : 'No photo'}
            </div>
            <input type="file" accept="image/*" id="about-photo-upload" />
            <input class="form-input" style="flex:1;min-width:200px;" id="about-image-url" value="${esc(a.image)}" />
          </div>
        </div>
      </div>

      <div class="admin-toolbar">
        <span style="color:var(--muted);font-weight:600;">${(a.officers || []).length} officer(s)</span>
        <button type="button" class="btn btn-accent btn-sm" id="add-officer-btn">+ Add Officer</button>
      </div>

      ${(a.officers || [])
        .map(
          (off, idx) => `
        <div class="editor-card" data-off-idx="${idx}">
          <div class="editor-card-header">
            <h3 class="editor-card-title">${esc(off.name || 'Officer')}</h3>
            <button type="button" class="btn btn-danger btn-sm" data-del-off="${idx}">Remove</button>
          </div>
          <div class="editor-grid-2">
            <div class="form-field">
              <label class="form-label">Name</label>
              <input class="form-input" data-off-field="name" value="${esc(off.name)}" />
            </div>
            <div class="form-field">
              <label class="form-label">Role</label>
              <input class="form-input" data-off-field="role" value="${esc(off.role)}" placeholder="President, Treasurer..." />
            </div>
          </div>
          <div class="form-field">
            <label class="form-label">Short Bio (optional)</label>
            <input class="form-input" data-off-field="bio" value="${esc(off.bio || '')}" />
          </div>
          <div class="form-field" style="margin-bottom:0;">
            <label class="form-label">Photo</label>
            <div class="photo-upload-row">
              <div class="photo-preview-sm">
                ${off.image ? `<img src="${esc(off.image)}" alt="" />` : 'No photo'}
              </div>
              <input type="file" accept="image/*" data-off-upload="${idx}" />
            </div>
          </div>
        </div>
      `
        )
        .join('')}
    `;

    ['heading', 'subheading', 'body'].forEach((f) => {
      document.getElementById(`about-${f}`)?.addEventListener('input', (e) => {
        siteData.about[f] = e.target.value;
        markDirty();
      });
    });
    document.getElementById('about-image-url')?.addEventListener('input', (e) => {
      siteData.about.image = e.target.value;
      markDirty();
    });
    document.getElementById('about-photo-upload')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      siteData.about.image = await compressImageFile(f, 1100);
      markDirty();
      renderAboutEditor(container);
    });

    document.getElementById('add-officer-btn')?.addEventListener('click', () => {
      siteData.about.officers.push({ id: `off-${Date.now()}`, name: 'New Officer', role: 'Officer', bio: '', image: '' });
      markDirty();
      renderAboutEditor(container);
    });

    container.querySelectorAll('[data-del-off]').forEach((btn) => {
      btn.addEventListener('click', () => {
        siteData.about.officers.splice(Number(btn.dataset.delOff), 1);
        markDirty();
        renderAboutEditor(container);
      });
    });

    container.querySelectorAll('[data-off-idx]').forEach((card) => {
      const idx = Number(card.dataset.offIdx);
      card.querySelectorAll('[data-off-field]').forEach((input) => {
        input.addEventListener('input', () => {
          siteData.about.officers[idx][input.dataset.offField] = input.value;
          if (input.dataset.offField === 'name') {
            card.querySelector('.editor-card-title').textContent = input.value || 'Officer';
          }
          markDirty();
        });
      });
      card.querySelector(`[data-off-upload="${idx}"]`)?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        siteData.about.officers[idx].image = await compressImageFile(f, 600);
        markDirty();
        renderAboutEditor(container);
      });
    });
  }

  // 6. SITE LINKS & SETTINGS EDITOR
  function renderLinksEditor(container) {
    const s = siteData.settings || {};
    const links = s.links || {};
    container.innerHTML = `
      <div class="editor-card">
        <div class="editor-card-header">
          <h3 class="editor-card-title">Club Links (Used Across Header, Footer, Home &amp; Connect)</h3>
        </div>
        <div class="editor-grid-2">
          <div class="form-field">
            <label class="form-label">Discord Invite URL</label>
            <input class="form-input" data-link-field="discord" value="${esc(links.discord)}" placeholder="https://discord.gg/..." />
          </div>
          <div class="form-field">
            <label class="form-label">Instagram URL</label>
            <input class="form-input" data-link-field="instagram" value="${esc(links.instagram)}" placeholder="https://instagram.com/..." />
          </div>
          <div class="form-field">
            <label class="form-label">Facebook URL</label>
            <input class="form-input" data-link-field="facebook" value="${esc(links.facebook)}" placeholder="https://facebook.com/..." />
          </div>
          <div class="form-field">
            <label class="form-label">Join the Club URL (True Blue Connects / Form)</label>
            <input class="form-input" data-link-field="joinClub" value="${esc(links.joinClub)}" placeholder="https://trueblueconnects.nau.edu/..." />
          </div>
          <div class="form-field">
            <label class="form-label">Club Contact Email</label>
            <input class="form-input" data-link-field="email" value="${esc(links.email)}" placeholder="sewingclub@nau.edu" />
          </div>
        </div>
      </div>

      <div class="editor-card">
        <div class="editor-card-header">
          <h3 class="editor-card-title">Homepage Banner &amp; General Settings</h3>
        </div>
        <div class="editor-grid-2">
          <div class="form-field">
            <label class="form-label">Club Name</label>
            <input class="form-input" data-set-field="clubName" value="${esc(s.clubName)}" />
          </div>
          <div class="form-field">
            <label class="form-label">Hero Headline</label>
            <input class="form-input" data-set-field="heroTitle" value="${esc(s.heroTitle)}" />
          </div>
        </div>
        <div class="form-field">
          <label class="form-label">Hero Subtitle</label>
          <input class="form-input" data-set-field="heroSubtitle" value="${esc(s.heroSubtitle)}" />
        </div>
        <div class="form-field">
          <label class="form-label">Footer Tagline</label>
          <input class="form-input" data-set-field="tagline" value="${esc(s.tagline)}" />
        </div>
        <div class="form-field">
          <label class="form-label">Shop / Cart Pickup Note</label>
          <input class="form-input" data-set-field="checkoutNote" value="${esc(s.checkoutNote)}" />
        </div>
        <div class="form-field">
          <label class="form-label">Discord Webhook URL (optional — pings officers when a form is submitted)</label>
          <input class="form-input" data-set-field="discordWebhookUrl" value="${esc(s.discordWebhookUrl || '')}" placeholder="https://discord.com/api/webhooks/..." />
        </div>
        <div class="form-field" style="margin-bottom:0;">
          <label class="form-label">Homepage Hero Background Photo</label>
          <div class="photo-upload-row">
            <div class="photo-preview-sm">
              ${s.heroImage ? `<img src="${esc(s.heroImage)}" alt="" />` : 'No photo'}
            </div>
            <input type="file" accept="image/*" id="hero-photo-upload" />
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-link-field]').forEach((input) => {
      input.addEventListener('input', () => {
        siteData.settings.links[input.dataset.linkField] = input.value;
        markDirty();
      });
    });

    container.querySelectorAll('[data-set-field]').forEach((input) => {
      input.addEventListener('input', () => {
        siteData.settings[input.dataset.setField] = input.value;
        markDirty();
      });
    });

    document.getElementById('hero-photo-upload')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      siteData.settings.heroImage = await compressImageFile(f, 1280);
      markDirty();
      renderLinksEditor(container);
    });
  }

  // 7. INBOX (Contact Messages & Custom Order Requests)
  function renderInbox(container) {
    if (!submissions.length) {
      container.innerHTML = `
        <div class="editor-card">
          <p style="margin:0;color:var(--muted);">No contact messages or custom order requests yet.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = submissions
      .map(
        (sub) => `
      <div class="editor-card">
        <div class="editor-card-header">
          <div>
            <span class="badge ${sub.type === 'custom_order' ? 'badge-sand' : 'badge-available'}" style="margin-right:8px;">
              ${sub.type === 'custom_order' ? 'Custom Order' : 'Contact Message'}
            </span>
            <strong style="font-size:18px;color:var(--navy);">${esc(sub.name)}</strong>
          </div>
          <div class="editor-card-actions">
            <select class="filter-select" style="padding:6px 30px 6px 12px;font-size:13px;" data-sub-status="${esc(sub.id)}">
              <option value="new" ${sub.status === 'new' ? 'selected' : ''}>New</option>
              <option value="reviewed" ${sub.status === 'reviewed' ? 'selected' : ''}>Reviewed</option>
              <option value="completed" ${sub.status === 'completed' ? 'selected' : ''}>Completed</option>
            </select>
            <button type="button" class="btn btn-danger btn-sm" data-del-sub="${esc(sub.id)}">Delete</button>
          </div>
        </div>
        <div class="submission-meta">
          <span>Email: <a href="mailto:${esc(sub.email)}" style="color:var(--navy);font-weight:700;">${esc(sub.email)}</a></span>
          <span>·</span>
          <span>${new Date(sub.createdAt).toLocaleString()}</span>
          ${sub.payload?.basedOn ? `<span>· Based on: <strong>${esc(sub.payload.basedOn)}</strong></span>` : ''}
          ${sub.payload?.budget ? `<span>· Budget: <strong>${esc(sub.payload.budget)}</strong></span>` : ''}
          ${sub.payload?.neededBy ? `<span>· Needed by: <strong>${esc(sub.payload.neededBy)}</strong></span>` : ''}
        </div>
        <div class="submission-body">${esc(sub.payload?.details || sub.payload?.message || '')}</div>
      </div>
    `
      )
      .join('');

    container.querySelectorAll('[data-sub-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const id = sel.dataset.subStatus;
        const status = sel.value;
        const item = submissions.find((s) => s.id === id);
        if (item) item.status = status;
        updateInboxBadge();
        if (mode === 'live') {
          await fetch('/api/admin/submissions', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, status }),
          });
        } else {
          localStorage.setItem(LOCAL_SUBS_KEY, JSON.stringify(submissions));
        }
        showToast('Status updated', 'success');
      });
    });

    container.querySelectorAll('[data-del-sub]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delSub;
        submissions = submissions.filter((s) => s.id !== id);
        updateInboxBadge();
        if (mode === 'live') {
          await fetch(`/api/admin/submissions?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
        } else {
          localStorage.setItem(LOCAL_SUBS_KEY, JSON.stringify(submissions));
        }
        renderInbox(container);
        showToast('Submission deleted', 'info');
      });
    });
  }

  // =========================================================================
  // Global Listeners
  // =========================================================================
  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwd = document.getElementById('admin-password').value;
    const errEl = document.getElementById('login-error');
    errEl?.classList.add('hidden');

    if (mode === 'live') {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pwd }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (errEl) {
          errEl.textContent = json.error || 'Incorrect password.';
          errEl.classList.remove('hidden');
        }
        return;
      }
      await enterDashboard();
    } else {
      if (pwd !== DEMO_PASSWORD) {
        if (errEl) {
          errEl.textContent = `Local preview password is "${DEMO_PASSWORD}".`;
          errEl.classList.remove('hidden');
        }
        return;
      }
      await enterDashboard();
    }
  });

  document.getElementById('logout-btn')?.addEventListener('click', async () => {
    if (mode === 'live') {
      await fetch('/api/admin/logout', { method: 'POST' });
    }
    window.location.reload();
  });

  document.getElementById('save-all-btn')?.addEventListener('click', saveAllChanges);

  document.querySelectorAll('.admin-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentTab = btn.dataset.tab;
      renderCurrentTab();
    });
  });

  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedChanges) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  checkSession();
})();
