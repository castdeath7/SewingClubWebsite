import { isAuthenticated, jsonResponse } from '../../_lib/auth.js';

export async function onRequestGet({ request, env }) {
  const authed = await isAuthenticated(request, env);
  return jsonResponse({
    authenticated: authed,
    configured: Boolean(env.ADMIN_PASSWORD),
    dbBound: Boolean(env.DB),
    stripeEnabled: Boolean(env.STRIPE_SECRET_KEY),
  });
}
