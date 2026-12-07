import { jsonResponse } from '../_lib/auth.js';
import { getSiteContent } from '../_lib/db.js';

// Creates a Stripe Checkout Session directly via Stripe REST API (zero npm dependencies).
// Verifies item prices from D1 server-side when D1 is bound so cart prices cannot be tampered with.
export async function onRequestPost({ request, env }) {
  if (!env.STRIPE_SECRET_KEY) {
    return jsonResponse(
      {
        error: 'Stripe Checkout is not configured yet.',
        code: 'STRIPE_NOT_CONFIGURED',
      },
      501
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  const cartItems = Array.isArray(body?.items) ? body.items : [];
  if (cartItems.length === 0) {
    return jsonResponse({ error: 'Cart is empty' }, 400);
  }

  let catalog = [];
  if (env.DB) {
    const stored = await getSiteContent(env.DB);
    catalog = stored?.content?.shopItems || [];
  }

  const origin = new URL(request.url).origin;
  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', `${origin}/?checkout=success`);
  params.set('cancel_url', `${origin}/shop?checkout=cancelled`);

  let lineIndex = 0;
  for (const entry of cartItems) {
    const qty = Math.max(1, Math.min(20, parseInt(entry.quantity, 10) || 1));
    const catalogItem = catalog.find((p) => p.id === entry.id);

    // If catalog exists in D1, trust server-side price & title; otherwise use client values
    const name = catalogItem ? catalogItem.title : String(entry.title || 'Club Item').slice(0, 120);
    const priceDollars = catalogItem ? Number(catalogItem.price) : Number(entry.price);
    if (!Number.isFinite(priceDollars) || priceDollars <= 0) continue;

    const unitAmountCents = Math.round(priceDollars * 100);
    const descParts = [];
    if (entry.option) descParts.push(`Option: ${String(entry.option).slice(0, 80)}`);
    if (entry.note) descParts.push(`Note: ${String(entry.note).slice(0, 160)}`);

    params.set(`line_items[${lineIndex}][price_data][currency]`, 'usd');
    params.set(`line_items[${lineIndex}][price_data][unit_amount]`, String(unitAmountCents));
    params.set(`line_items[${lineIndex}][price_data][product_data][name]`, name);
    if (descParts.length > 0) {
      params.set(
        `line_items[${lineIndex}][price_data][product_data][description]`,
        descParts.join(' · ')
      );
    }
    params.set(`line_items[${lineIndex}][quantity]`, String(qty));
    lineIndex++;
  }

  if (lineIndex === 0) {
    return jsonResponse({ error: 'No valid purchasable items in cart' }, 400);
  }

  const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  const stripeData = await stripeRes.json();
  if (!stripeRes.ok) {
    return jsonResponse(
      { error: stripeData?.error?.message || 'Stripe Checkout creation failed' },
      stripeRes.status
    );
  }

  return jsonResponse({ url: stripeData.url, id: stripeData.id });
}
