/**
 * Server-side booking mail sender.
 *
 * The browser's own relays (FormSubmit) need a one-time activation click and
 * can be blocked by extensions. This module powers the site's own endpoint
 * (`/api/booking` on Vercel, `/.netlify/functions/booking` on Netlify), which
 * sends the booking from the company's own mail provider — no activation step,
 * nothing for an ad-blocker to block.
 *
 * It handles two kinds of mail now:
 *
 *   1. the booking notification to the COMPANY inbox (sendBookingMail), and
 *   2. the thank-you confirmation with the PDF receipt to the CUSTOMER
 *      (backend/confirmationMail.mjs, built on sendProviderMail below).
 *
 * Configure ONE of these environment variables on the host (see .env.example):
 *
 *   BREVO_API_KEY       + MAIL_FROM          https://brevo.com (recommended)
 *   RESEND_API_KEY      + MAIL_FROM          https://resend.com
 *   SENDGRID_API_KEY    + MAIL_FROM          https://sendgrid.com
 *   WEB3FORMS_KEY                            https://web3forms.com
 *   MAIL_WEBHOOK_URL                         any URL that accepts JSON
 *
 * With none configured the endpoint answers `501 {configured:false}` and the
 * browser automatically falls back to FormSubmit.
 */

export const DEFAULT_INBOX = 'contactgridmaster@gmail.com';
export const DEFAULT_FROM = 'Grid Master Website <onboarding@resend.dev>';
export const DEFAULT_SENDER_NAME = 'Grid Master Website';

const asText = (value) => (value === undefined || value === null ? '' : String(value));

// Only these customer fields are meaningful to a mail/sheet provider. In
// particular, never forward arbitrary request keys: Web3Forms spreads its
// booking object into the JSON body and an attacker must not be able to
// override access_key, recipient fields, or relay metadata.
const DELIVERY_FIELDS = [
  'booking_reference',
  'customer_name',
  'customer_phone',
  'customer_email',
  'email',
  'property_location',
  'purpose',
  'service_required',
  'lead_engineer',
  'scheduled_date',
  'time_slot',
  'notes',
  'selected_equipment',
  'equipment_package_total',
];

export function bookingForDelivery(booking = {}) {
  const out = {};
  for (const field of DELIVERY_FIELDS) {
    if (booking[field] !== undefined && booking[field] !== null) out[field] = asText(booking[field]);
  }
  return out;
}

/** Split `Name <address>` (or a bare address) into its parts. */
export function parseFromAddress(fromRaw) {
  const raw = asText(fromRaw).trim() || DEFAULT_FROM;
  const match = raw.match(/^(.*?)<([^>]+)>\s*$/);
  if (!match) return { raw, name: DEFAULT_SENDER_NAME, email: raw.replace(/^"|"$/g, '').trim() };
  return {
    raw,
    name: match[1].trim().replace(/^"|"$/g, '') || DEFAULT_SENDER_NAME,
    email: match[2].trim(),
  };
}

/** Turn the browser payload into a readable, escaped mail. */
export function renderBookingMail(booking = {}, { inbox = DEFAULT_INBOX } = {}) {
  const rows = [
    ['Booking Reference', booking.booking_reference],
    ['Customer Name', booking.customer_name],
    ['Phone Number', booking.customer_phone],
    ['Email Address', booking.customer_email || booking.email],
    ['Property Location', booking.property_location],
    ['Purpose', booking.purpose],
    ['Service Required', booking.service_required],
    ['Lead Engineer', booking.lead_engineer],
    ['Scheduled Audit Date', booking.scheduled_date],
    ['Time Slot', booking.time_slot],
    ['Special Notes', booking.notes],
    ['Selected Equipment', booking.selected_equipment],
    ['Equipment Package Total', booking.equipment_package_total],
  ].filter(([, value]) => asText(value).trim() !== '');

  const escape = (value) =>
    asText(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\"/g, '&quot;');

  // Strip CR/LF (and other control characters) from the subject: it is built
  // from attacker-controlled input, and a newline in a mail subject is the
  // classic e-mail header-injection vector. Current providers are JSON APIs
  // (which do not build raw headers), but this keeps the code safe if a raw
  // SMTP/webhook relay is ever added.
  const stripControls = (value) => asText(value).replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').trim();
  const subject =
    stripControls(booking._subject) ||
    `New Solar Integration Booking${booking.booking_reference ? ` [${stripControls(booking.booking_reference)}]` : ''} - ${stripControls(booking.customer_name)}`;

  const textBody = [
    'GRID MASTER SOLAR SYSTEMS — NEW BOOKING',
    '========================================',
    ...rows.map(([label, value]) => `${label.padEnd(22)}: ${asText(value)}`),
    '',
    `Reply directly to ${asText(booking.customer_email || booking.email) || 'the customer'} to answer this enquiry.`,
    `Booking mail delivered to ${inbox}.`,
  ].join('\n');

  const htmlBody = `<!doctype html><html><body style=\"margin:0;background:#f8fafc;padding:24px;font-family:Segoe UI,Arial,sans-serif;color:#0f172a\">
  <table role=\"presentation\" width=\"100%\" style=\"max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden\">
    <tr><td style=\"background:#0f172a;padding:20px 24px\">
      <p style=\"margin:0;color:#fbbf24;font-size:12px;letter-spacing:.14em;text-transform:uppercase;font-weight:700\">Grid Master Solar Systems</p>
      <h1 style=\"margin:6px 0 0;color:#ffffff;font-size:20px\">New Solar Integration Booking</h1>
      <p style=\"margin:6px 0 0;color:#94a3b8;font-size:12px\">Reference ${escape(booking.booking_reference)} &middot; submitted from the website</p>
    </td></tr>
    <tr><td style=\"padding:8px 24px 24px\">
      <table role=\"presentation\" width=\"100%\" style=\"border-collapse:collapse;font-size:14px\">
        ${rows
          .map(
            ([label, value], index) => `<tr>
          <td style=\"padding:10px 12px;border-bottom:1px solid #e2e8f0;background:${index % 2 ? '#f8fafc' : '#ffffff'};color:#475569;font-weight:600;width:42%\">${escape(label)}</td>
          <td style=\"padding:10px 12px;border-bottom:1px solid #e2e8f0;background:${index % 2 ? '#f8fafc' : '#ffffff'};color:#0f172a;white-space:pre-wrap\">${escape(value)}</td>
        </tr>`
          )
          .join('')}
      </table>
      <p style=\"margin:20px 0 0;font-size:13px;color:#475569\">Reply to this mail to answer <strong>${escape(booking.customer_name)}</strong> directly${
        booking.customer_email || booking.email ? ` (${escape(booking.customer_email || booking.email)})` : ''
      }.</p>
    </td></tr>
  </table>
</body></html>`;

  return { subject, textBody, htmlBody, to: inbox };
}

/**
 * Normalise a mail object's attachments across providers.
 * Attachment shape used internally:
 *   { filename, contentBase64, contentType } (only base64 PDF receipts today)
 */
const hasAttachments = (mail) => Array.isArray(mail.attachments) && mail.attachments.length > 0;

/**
 * Pick the first configured provider. Each provider exposes:
 *   name                  identifier ('resend', 'brevo', ...)
 *   configured            always true here (the fallback object says false)
 *   to                    default recipient (the company inbox, MAIL_TO)
 *   canChooseRecipient    false when mails can only ever reach the site owner
 *   supportsAttachments   false when files cannot ride along
 *   send(fetch, mail, booking) → fetch-Response-like
 * @returns {{name: string, configured: boolean, to: string, canChooseRecipient?: boolean, supportsAttachments?: boolean, send?: Function, reason?: string}}
 */
export function resolveProvider(env = {}) {
  const from = parseFromAddress(env.MAIL_FROM);
  const to = asText(env.MAIL_TO).trim() || DEFAULT_INBOX;
  const recipientOf = (mail) => asText(mail.to).trim() || to;
  const senderName = (mail, fallback = DEFAULT_SENDER_NAME) => asText(mail.fromName).trim() || from.name || fallback;

  if (asText(env.RESEND_API_KEY).trim()) {
    const key = env.RESEND_API_KEY.trim();
    return {
      name: 'resend',
      configured: true,
      to,
      canChooseRecipient: true,
      supportsAttachments: true,
      send: (fetchImpl, mail) =>
        fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: asText(mail.fromName).trim() ? `${mail.fromName} <${from.email}>` : from.raw,
            to: [recipientOf(mail)],
            subject: mail.subject,
            text: mail.textBody,
            html: mail.htmlBody,
            reply_to: mail.replyTo || undefined,
            attachments: hasAttachments(mail)
              ? mail.attachments.map((a) => ({ filename: a.filename, content: a.contentBase64 }))
              : undefined,
          }),
        }),
    };
  }

  if (asText(env.BREVO_API_KEY).trim()) {
    const key = env.BREVO_API_KEY.trim();
    return {
      name: 'brevo',
      configured: true,
      to,
      canChooseRecipient: true,
      supportsAttachments: true,
      send: (fetchImpl, mail) =>
        fetchImpl('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            sender: { email: from.email, name: senderName(mail) },
            to: [{ email: recipientOf(mail) }],
            replyTo: mail.replyTo ? { email: mail.replyTo } : undefined,
            subject: mail.subject,
            textContent: mail.textBody,
            htmlContent: mail.htmlBody,
            attachment: hasAttachments(mail)
              ? mail.attachments.map((a) => ({ name: a.filename, content: a.contentBase64 }))
              : undefined,
          }),
        }),
    };
  }

  if (asText(env.SENDGRID_API_KEY).trim()) {
    const key = env.SENDGRID_API_KEY.trim();
    return {
      name: 'sendgrid',
      configured: true,
      to,
      canChooseRecipient: true,
      supportsAttachments: true,
      send: (fetchImpl, mail) =>
        fetchImpl('https://api.sendgrid.com/v3/mail/send', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            personalizations: [{ to: [{ email: recipientOf(mail) }] }],
            from: { email: from.email, name: senderName(mail) },
            reply_to: mail.replyTo ? { email: mail.replyTo } : undefined,
            subject: mail.subject,
            content: [
              { type: 'text/plain', value: mail.textBody },
              { type: 'text/html', value: mail.htmlBody },
            ],
            attachments: hasAttachments(mail)
              ? mail.attachments.map((a) => ({
                  content: a.contentBase64,
                  filename: a.filename,
                  type: a.contentType || 'application/pdf',
                  disposition: 'attachment',
                }))
              : undefined,
          }),
        }),
    };
  }

  if (asText(env.WEB3FORMS_KEY).trim()) {
    const key = env.WEB3FORMS_KEY.trim();
    return {
      name: 'web3forms',
      configured: true,
      to,
      // Web3Forms always mails the address the access key belongs to — it
      // cannot deliver anything to the customer, and it takes no attachments.
      canChooseRecipient: false,
      supportsAttachments: false,
      send: (fetchImpl, mail, booking) =>
        fetchImpl('https://api.web3forms.com/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            access_key: key,
            subject: mail.subject,
            from_name: senderName(mail),
            replyto: mail.replyTo,
            ...booking,
          }),
        }),
    };
  }

  if (asText(env.MAIL_WEBHOOK_URL).trim()) {
    const url = env.MAIL_WEBHOOK_URL.trim();
    return {
      name: 'webhook',
      configured: true,
      to,
      canChooseRecipient: true,
      supportsAttachments: true,
      send: (fetchImpl, mail, booking) =>
        fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            ...booking,
            to: recipientOf(mail),
            subject: mail.subject,
            text: mail.textBody,
            html: mail.htmlBody,
            attachments: hasAttachments(mail)
              ? mail.attachments.map((a) => ({
                  filename: a.filename,
                  content_base64: a.contentBase64,
                  content_type: a.contentType || 'application/pdf',
                }))
              : undefined,
          }),
        }),
    };
  }

  return { name: 'none', configured: false, to, reason: 'No mail provider configured on this host.' };
}

/** Fetch with a hard timeout so a hanging provider never hangs the form. */
async function withTimeout(fetchImpl, url, init, ms = 9000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), ms) : null;
  try {
    return await fetchImpl(url, { ...init, signal: controller ? controller.signal : undefined });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Hand one rendered mail to one provider. Never throws — the caller gets a
 * structured verdict. Shared by the booking notification and the customer
 * confirmation.
 * @returns {Promise<{configured: boolean, ok: boolean, provider: string, status?: number, error?: string, message?: string}>}
 */
export async function sendProviderMail(provider, mail, booking, { fetchImpl } = {}) {
  if (!provider?.configured) {
    return { configured: false, ok: false, provider: provider?.name || 'none', error: provider?.reason || 'No mail provider configured on this host.' };
  }

  const doFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
  if (!doFetch) {
    return { configured: true, ok: false, provider: provider.name, error: 'No fetch implementation available.' };
  }

  try {
    const res = await provider.send((url, init) => withTimeout(doFetch, url, init), mail, bookingForDelivery(booking));
    const raw = await res.text().catch(() => '');
    if (res.ok) {
      return { configured: true, ok: true, provider: provider.name, status: res.status, message: raw.slice(0, 300) };
    }
    return {
      configured: true,
      ok: false,
      provider: provider.name,
      status: res.status,
      error: extractError(raw) || `Mail provider answered HTTP ${res.status}.`,
    };
  } catch (error) {
    return {
      configured: true,
      ok: false,
      provider: provider.name,
      error: error?.name === 'AbortError' ? 'The mail provider did not answer in time.' : error?.message || String(error),
    };
  }
}

/**
 * Send one booking notification to the company inbox. Never throws.
 * @returns {Promise<{configured: boolean, ok: boolean, provider: string, status?: number, error?: string, skipped?: boolean}>}
 */
export async function sendBookingMail({ booking = {}, env = {}, fetchImpl } = {}) {
  const provider = resolveProvider(env);
  if (!provider.configured) {
    return { configured: false, ok: false, provider: provider.name, error: provider.reason };
  }

  const mail = renderBookingMail(booking, { inbox: provider.to });
  mail.replyTo = asText(booking.customer_email || booking.email || booking._replyto).trim() || undefined;

  return sendProviderMail(provider, mail, booking, { fetchImpl });
}

export function extractError(raw) {
  if (!raw) return '';
  try {
    const data = JSON.parse(raw);
    return (
      data?.error?.message ||
      data?.message ||
      (Array.isArray(data?.errors) ? data.errors.map((e) => e.message || e).join(', ') : '') ||
      data?.error ||
      ''
    );
  } catch {
    return String(raw).slice(0, 200);
  }
}
