/**
 * Shared handler for the site's own booking mail relay.
 *
 * Used by `api/booking.js` (Vercel) and `netlify/functions/booking.mjs`.
 * Answers JSON in every case so the browser can decide what to do next:
 *
 *   200 {success:true, customerMail}  booking handed to the mail provider;
 *                                     `customerMail` reports whether the
 *                                     customer's thank-you mail with the PDF
 *                                     receipt was sent ('sent' / 'failed' /
 *                                     'disabled' / 'unsupported' / 'skipped')
 *   501 {configured:false}            host has no MAIL_* variables — the browser
 *                                     falls back to FormSubmit automatically
 *   400 / 403 / 429 / 502             validation / captcha-or-origin / throttling /
 *                                     provider error
 *
 * Anti-abuse layers (see .env.example):
 *   - Cloudflare Turnstile CAPTCHA, verified server-side for every request
 *     that can send mail or write to the sheet. Missing configuration,
 *     missing tokens and invalid tokens are all rejected (fail-closed).
 *   - Per-IP throttle (12/hour) using the platform-supplied client IP.
 *   - Per-recipient cap on customer confirmation e-mails (3/day per address)
 *     so the endpoint cannot be used to bomb a victim's inbox.
 *   - Origin check: browser POSTs from a foreign origin are rejected.
 *   - Honeypot field (`_honey`) for dumb bots.
 */

import { sendBookingMail, resolveProvider } from './mailProvider.mjs';
import { sendCustomerConfirmationMail, confirmationStatus } from './confirmationMail.mjs';
import { logBookingToSheet } from './sheetLogger.mjs';

const MAX_BODY_BYTES = 32 * 1024;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 12;

// Per-recipient cap on customer confirmation e-mails: at most this many
// "Booking Confirmed" mails may be sent to one address per day, no matter how
// many booking requests arrive. This stops the endpoint being used as an
// e-mail-bombing cannon against a victim address.
const CONFIRM_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_CONFIRMATIONS_PER_RECIPIENT = 3;

// Best-effort in-memory throttle (per warm instance) — enough to stop a casual
// spam script from using the endpoint as an open relay. NOTE: serverless
// instances are ephemeral and scale out, so for production-grade limiting move
// this to a shared store (Vercel KV / Upstash Redis / Netlify Blobs). The
// Turnstile CAPTCHA below is the primary control; this is defence-in-depth.
const hits = new Map();
const confirmations = new Map();

function throttled(key, now = Date.now()) {
  const recent = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 500) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
  }
  return recent.length > MAX_PER_WINDOW;
}

/** Has this recipient already received the daily maximum of confirmation mails? */
function confirmationCapped(email, now = Date.now()) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return false;
  const recent = (confirmations.get(key) || []).filter((t) => now - t < CONFIRM_WINDOW_MS);
  if (recent.length >= MAX_CONFIRMATIONS_PER_RECIPIENT) {
    confirmations.set(key, recent);
    return true;
  }
  recent.push(now);
  confirmations.set(key, recent);
  if (confirmations.size > 1000) {
    for (const [k, v] of confirmations) if (!v.some((t) => now - t < CONFIRM_WINDOW_MS)) confirmations.delete(k);
  }
  return false;
}

function json(status, body) {
  return {
    statusCode: status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(body),
  };
}

function clientIp(event) {
  const headers = event.headers || {};
  // Netlify exposes the verified client address on context.clientAddress;
  // Vercel's request context can provide sourceIp as well. Prefer those
  // platform-supplied values over headers that a client may be able to set.
  const platformIp = event.context?.clientAddress || event.requestContext?.http?.sourceIp;
  // For x-forwarded-for, the LAST entry is the one appended by the closest
  // proxy (the platform); earlier entries can be spoofed by the client, so
  // never trust the first entry for rate limiting.
  const forwarded = headers['x-forwarded-for'];
  const lastForwarded = forwarded
    ? forwarded.split(',').map((s) => s.trim()).filter(Boolean).pop()
    : '';
  return (
    platformIp ||
    headers['x-real-ip']?.trim() ||
    lastForwarded ||
    'unknown'
  );
}

/**
 * Reject browser POSTs whose Origin does not match the site's own host
 * (CSRF / cross-site abuse). Non-browser clients send no Origin and are
 * unaffected — they are governed by the CAPTCHA + throttles instead.
 */
function foreignOrigin(event) {
  const headers = event.headers || {};
  const origin = headers['origin'] || headers['Origin'];
  if (!origin) return false;
  const host = headers['host'] || headers['Host'] || '';
  try {
    return new URL(origin).host !== host;
  } catch {
    return true; // unparseable Origin — treat as foreign
  }
}

/**
 * Verify a Cloudflare Turnstile token server-side. This is deliberately
 * fail-closed: without TURNSTILE_SECRET there is no safe way to enable the
 * external booking side effects. Never throws and never returns provider or
 * secret details to the caller.
 */
export async function verifyTurnstile(token, { env = {}, fetchImpl, remoteIp } = {}) {
  const secret = String(env.TURNSTILE_SECRET || '').trim();
  if (!secret) {
    return { enforced: true, ok: false, error: 'Secure booking is not configured. Please contact the site owner.' };
  }
  const doFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
  if (!doFetch) return { enforced: true, ok: false, error: 'CAPTCHA verification unavailable.' };
  if (!token) return { enforced: true, ok: false, error: 'CAPTCHA token missing. Please complete the human check and retry.' };
  try {
    const verification = { secret, response: token };
    if (remoteIp && remoteIp !== 'unknown') verification.remoteip = remoteIp;
    const res = await doFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(verification),
    });
    const data = typeof res?.json === 'function'
      ? await res.json().catch(() => ({}))
      : await res?.text().then((raw) => JSON.parse(raw)).catch(() => ({}));
    if (res?.ok !== false && data && data.success === true) return { enforced: true, ok: true };
    return { enforced: true, ok: false, error: 'CAPTCHA verification failed. Please complete the human check and retry.' };
  } catch {
    return { enforced: true, ok: false, error: 'CAPTCHA verification could not be completed. Please retry.' };
  }
}

// Per-field maximum lengths. The 32 KB body cap alone lets one field swallow
// the whole budget, which bloats e-mails, the PDF receipt and the sheet row
// (and can push mail providers over their size limits). Reject early instead.
const FIELD_MAX = {
  customer_name: 100,
  customer_phone: 30,
  customer_email: 254,
  email: 254,
  property_location: 300,
  purpose: 100,
  service_required: 200,
  lead_engineer: 100,
  scheduled_date: 30,
  time_slot: 50,
  notes: 2000,
  selected_equipment: 2000,
  equipment_package_total: 100,
  booking_reference: 40,
  _subject: 200,
};

export function validateBooking(booking) {
  if (!booking || typeof booking !== 'object') return 'Missing booking payload.';
  if (booking._honey) return 'Spam detected.';
  const name = String(booking.customer_name || '').trim();
  const phone = String(booking.customer_phone || '').trim();
  const email = String(booking.customer_email || booking.email || '').trim();
  if (name.length < 2) return 'A customer name is required.';
  if (phone.replace(/\D/g, '').length < 7) return 'A valid phone number is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'A valid customer email is required.';
  if (String(booking.property_location || '').trim().length < 3) return 'A property location is required.';
  for (const [field, max] of Object.entries(FIELD_MAX)) {
    const value = booking[field];
    if (value !== undefined && value !== null && String(value).length > max) {
      return `The ${field.replace(/_/g, ' ')} field is too long (max ${max} characters).`;
    }
  }
  return null;
}

export async function handleBookingRequest(event, { env = {}, fetchImpl } = {}) {
  const method = (event.httpMethod || event.method || 'POST').toUpperCase();
  if (method !== 'POST') return json(405, { success: false, error: 'Use POST for booking submissions.' });

  const rawBody = event.body || '';
  const bodyBytes = typeof Buffer !== 'undefined'
    ? Buffer.byteLength(rawBody, 'utf8')
    : new TextEncoder().encode(rawBody).length;
  if (bodyBytes > MAX_BODY_BYTES) return json(413, { success: false, error: 'Booking payload too large.' });

  let booking;
  try {
    const parsed = JSON.parse(rawBody || '{}');
    booking = parsed?.booking && typeof parsed.booking === 'object' ? parsed.booking : parsed;
  } catch {
    return json(400, { success: false, error: 'Booking payload must be valid JSON.' });
  }

  const problem = validateBooking(booking);
  if (problem) return json(400, { success: false, error: problem });

  // Cross-site browser POSTs are refused before any work happens.
  if (foreignOrigin(event)) {
    return json(403, { success: false, error: 'This booking form can only be submitted from the Grid Master website.' });
  }

  const provider = resolveProvider(env);
  const sheetConfigured = sheetPromiseEnvConfigured(env);

  // With neither a mail provider nor a sheet configured there are no external
  // side effects, so preserve the existing 501 fallback without requiring a
  // CAPTCHA. Every request that can send mail or write a row is fail-closed.
  if (!provider.configured && !sheetConfigured) {
    return json(501, {
      success: false,
      configured: false,
      logged: false,
      error: 'No mail provider configured on this host — use the FormSubmit relay or set MAIL_* variables.',
    });
  }

  // Human check (Cloudflare Turnstile) is mandatory for every request with
  // external side effects. verifyTurnstile also fails closed when the secret
  // is absent, so an insecure configuration cannot silently disable it.
  const captcha = await verifyTurnstile(booking.turnstile_token, {
    env,
    fetchImpl,
    remoteIp: clientIp(event),
  });
  if (!captcha.ok) {
    return json(403, { success: false, error: captcha.error || 'CAPTCHA verification failed.' });
  }

  if (throttled(clientIp(event))) {
    return json(429, { success: false, error: 'Too many booking mails from this network. Please try again later.' });
  }

  // Log every validated booking to the owner's Google Sheet (if configured),
  // independently of whether a mail provider is set up. This never changes
  // the HTTP status or body shape the browser expects — a sheet failure is
  // swallowed here and only the `logged` flag reflects it.
  const sheetPromise = logBookingToSheet({ booking, env, fetchImpl, clientIp: clientIp(event) }).catch((error) => ({
    configured: sheetConfigured,
    ok: false,
    error: error?.message || String(error),
  }));
  if (!provider.configured) {
    const sheetResult = await sheetPromise;
    return json(501, {
      success: false,
      configured: false,
      logged: Boolean(sheetResult?.ok),
      error: 'No mail provider configured on this host — use the FormSubmit relay or set MAIL_* variables.',
    });
  }

  // Per-recipient cap: never send more than MAX_CONFIRMATIONS_PER_RECIPIENT
  // confirmation e-mails to one address per day, however many bookings arrive.
  // The company notification and the sheet row still go through — only the
  // customer-facing mail is skipped, so a victim address cannot be bombed.
  const customerEmail = String(booking.customer_email || booking.email || '').trim();
  const confirmationSkipped = confirmationCapped(customerEmail);

  // Company notification and customer thank-you mail (with the PDF receipt)
  // are independent jobs — run them together, never let one block the other.
  const [mailResult, confirmationResult, sheetResult] = await Promise.all([
    sendBookingMail({ booking, env, fetchImpl }),
    confirmationSkipped
      ? Promise.resolve({
          ok: false,
          skipped: true,
          provider: provider.name,
          reason: 'Daily confirmation limit reached for this address.',
        })
      : sendCustomerConfirmationMail({ booking, env, fetchImpl }).catch((error) => ({
          ok: false,
          provider: provider.name,
          error: error?.message || String(error),
        })),
    sheetPromise,
  ]);

  const customerMail = {
    sent: confirmationResult?.ok === true,
    status: confirmationStatus(confirmationResult),
  };
  if (customerMail.sent) customerMail.to = confirmationResult.to;
  // Provider error text can contain internal configuration or recipient
  // details. Keep it server-side; the public response only reports status.
  if (!customerMail.sent && confirmationResult?.reason) customerMail.reason = confirmationResult.reason;

  if (mailResult.ok) {
    return json(200, {
      success: true,
      provider: mailResult.provider,
      to: provider.to,
      logged: Boolean(sheetResult?.ok),
      customerMail,
      message: customerMail.sent
        ? `Booking e-mailed from the ${mailResult.provider} relay, and a confirmation with the PDF receipt was e-mailed to the customer.`
        : `Booking e-mailed from the ${mailResult.provider} relay.`,
    });
  }
  return json(502, {
    success: false,
    provider: mailResult.provider,
    logged: Boolean(sheetResult?.ok),
    customerMail,
    error: 'The mail provider refused the booking.',
  });
}

function sheetPromiseEnvConfigured(env) {
  return Boolean(String(env?.GOOGLE_SHEETS_WEBHOOK_URL || '').trim());
}

export default handleBookingRequest;
