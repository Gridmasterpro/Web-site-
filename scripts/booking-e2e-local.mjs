#!/usr/bin/env node
/**
 * Local end-to-end booking verification — the "example order".
 *
 * Exercises the REAL production code path (`backend/handleBooking.mjs`):
 * validation → origin check → Turnstile verification → Brevo mail provider
 * (company notification + customer confirmation with the PDF receipt) →
 * Google Sheet logger → response. All third-party endpoints are intercepted
 * in-process and captured; the Apps Script webhook runs on a real local HTTP
 * server so the actual network POST is exercised too.
 *
 * Run:  node scripts/booking-e2e-local.mjs        (exit 0 = all green)
 *
 * No secrets, no external network, no side effects outside this process.
 */
import { createServer } from 'node:http';
import { handleBookingRequest } from '../backend/handleBooking.mjs';
import { handleBookingHealthRequest } from '../backend/bookingHealth.mjs';

let pass = 0;
let fail = 0;
const results = [];
function check(name, condition, detail = '') {
  if (condition) {
    pass += 1;
    results.push(`  PASS  ${name}`);
  } else {
    fail += 1;
    results.push(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/* ------------------------------------------------------------------ *
 * Endpoint capture: Brevo API + Cloudflare Turnstile are intercepted in
 * the fetch wrapper; the Apps Script webhook is a real local HTTP server.
 * ------------------------------------------------------------------ */
const captured = { brevo: [], turnstile: 0, webhook: [] };
const realFetch = globalThis.fetch;

const fetchImpl = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('challenges.cloudflare.com')) {
    captured.turnstile += 1;
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (u.includes('api.brevo.com')) {
    captured.brevo.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ messageId: `e2e-${captured.brevo.length}` }), { status: 201 });
  }
  if (u.startsWith('https://e2e-mail-webhook.invalid/')) {
    captured.webhook.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  }
  return realFetch(url, init);
};

// Real HTTP server playing the Google Apps Script /exec endpoint.
const sheetHits = [];
const sheetServer = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const payload = JSON.parse(raw || '{}');
    sheetHits.push(payload);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, added: 1, sheet: 'E2E', mode: payload.mode }));
  });
});
await new Promise((resolve) => sheetServer.listen(0, '127.0.0.1', resolve));
const sheetUrl = `http://127.0.0.1:${sheetServer.address().port}/macros/s/e2e/exec`;

/* ------------------------------------------------------------------ *
 * The example booking (clearly marked, safe to delete anywhere it lands)
 * ------------------------------------------------------------------ */
const REF = 'GM-SR-E2E-LOCAL';
const booking = {
  _subject: `New Solar Integration Booking [${REF}] - E2E Verification`,
  _template: 'table',
  _captcha: 'true',
  email: 'contactgridmaster@gmail.com',
  booking_reference: REF,
  customer_name: 'E2E Verification (agent test — not a customer)',
  customer_phone: '9999999999',
  customer_email: 'contactgridmaster@gmail.com',
  property_location: 'E2E test address — sandbox only, not a real property',
  purpose: 'Home (Residential)',
  service_required: 'Solar Designing & 3D Simulation',
  lead_engineer: 'GANDHAMANENI GOUTHAM (Head Engineer)',
  scheduled_date: '2027-01-05',
  time_slot: '09:00 AM - 11:00 AM',
  notes: 'Automated end-to-end verification booking (scripts/booking-e2e-local.mjs). Safe to delete.',
};
const post = (env, { body, headers = { host: '127.0.0.1:3000' }, method = 'POST' } = {}) =>
  handleBookingRequest(
    { httpMethod: method, headers, body: typeof body === 'string' ? body : JSON.stringify(body) },
    { env, fetchImpl }
  );

const goodEnv = {
  BREVO_API_KEY: 'e2e-fake-key-xk92',
  MAIL_FROM: 'Grid Master Solar Systems <contactgridmaster@gmail.com>',
  MAIL_TO: 'contactgridmaster@gmail.com',
  GOOGLE_SHEETS_WEBHOOK_URL: sheetUrl,
  GOOGLE_SHEETS_SECRET: 'e2e-local-secret',
  TURNSTILE_SECRET: 'e2e-turnstile-secret',
};

/* 1 — wrong method */
{
  const r = await post(goodEnv, { method: 'GET', body: '' });
  check('guard: GET /api/booking answered 405', r.statusCode === 405);
}

/* 2 — payload too large */
{
  const r = await post(goodEnv, { body: JSON.stringify({ customer_name: 'x'.repeat(40000) }) });
  check('guard: oversized payload answered 413', r.statusCode === 413);
}

/* 3 — invalid JSON */
{
  const r = await post(goodEnv, { body: '{not json' });
  check('guard: invalid JSON answered 400', r.statusCode === 400);
}

/* 4 — honeypot spam */
{
  const r = await post(goodEnv, { body: { ...booking, _honey: 'spam-bot-was-here', turnstile_token: 't' } });
  check('guard: honeypot field answered 400 (spam)', r.statusCode === 400);
}

/* 5 — missing customer name */
{
  const r = await post(goodEnv, { body: { ...booking, customer_name: '', turnstile_token: 't' } });
  check('guard: empty customer name answered 400', r.statusCode === 400);
}

/* 6 — foreign origin: app-403 ALWAYS carries a JSON message
   (the message-less 403 seen in production came from the hosting layer) */
{
  const r = await post(goodEnv, {
    body: { ...booking, turnstile_token: 't' },
    headers: { host: '127.0.0.1:3000', origin: 'https://evil.example' },
  });
  const data = JSON.parse(r.body);
  check('guard: foreign origin answered 403', r.statusCode === 403);
  check('guard: origin-403 carries a human-readable message', /only be submitted from the Grid Master website/.test(data.error || ''), data.error);
}

/* 7 — captcha token missing while a provider IS configured */
{
  const r = await post(goodEnv, { body: { ...booking } });
  const data = JSON.parse(r.body);
  check('guard: missing Turnstile token answered 403', r.statusCode === 403);
  check('guard: captcha-403 carries a human-readable message', /CAPTCHA/.test(data.error || ''), data.error);
}

/* 8 — nothing configured → honest 501 fallback to FormSubmit */
{
  const r = await post({}, { body: { ...booking } });
  const data = JSON.parse(r.body);
  check('guard: unconfigured host answered 501', r.statusCode === 501);
  check('guard: 501 body says configured:false', data.configured === false);
}

/* 9 — THE EXAMPLE ORDER: full happy path through the real pipeline */
{
  captured.brevo.length = 0;
  sheetHits.length = 0;
  const r = await post(goodEnv, { body: { ...booking, turnstile_token: 'e2e-human-token' } });
  const data = JSON.parse(r.body);

  check('booking: answered HTTP 200 success:true', r.statusCode === 200 && data.success === true, JSON.stringify(data).slice(0, 200));
  check('booking: provider = brevo (the production provider path)', data.provider === 'brevo');
  check('booking: Turnstile was actually verified server-side', captured.turnstile === 1);
  check('booking: sheet logger reported logged:true', data.logged === true);

  // Company notification
  const company = captured.brevo.find((m) => m.to?.[0]?.email === 'contactgridmaster@gmail.com' && !m.attachment);
  check('mail: company notification sent via Brevo', Boolean(company));
  check('mail: company subject carries the booking reference', Boolean(company && company.subject.includes(REF)));
  check('mail: company notification carries reply-to customer', Boolean(company && company.replyTo?.email === 'contactgridmaster@gmail.com'));

  // Customer confirmation with the PDF receipt
  const customer = captured.brevo.find((m) => Array.isArray(m.attachment) && m.attachment.length > 0);
  check('mail: customer confirmation sent with an attachment', Boolean(customer));
  const pdf = customer?.attachment?.[0];
  const pdfStarts = pdf && Buffer.from(pdf.content, 'base64').subarray(0, 5).toString('latin1');
  check('mail: attachment is a real PDF (%PDF header)', pdfStarts === '%PDF-', pdfStarts);
  check('mail: customer confirmation subject thanks the customer', Boolean(customer && /Booking Confirmed/.test(customer.subject)));

  // Sheet row via the REAL HTTP POST to the Apps Script endpoint
  const rowPayload = sheetHits[0];
  check('sheet: row POSTed to the Apps Script webhook', sheetHits.length === 1);
  check('sheet: shared secret matches', rowPayload?.secret === 'e2e-local-secret');
  check('sheet: row carries the booking reference', rowPayload?.booking?.booking_reference === REF);
  check('sheet: row is timestamped and IP-fingerprinted (privacy)', Boolean(rowPayload?.booking?.timestamp && /^ip:[0-9a-f]{8}$/.test(rowPayload.booking.source_ip || '')));
}

/* 10 — webhook provider path (MAIL_WEBHOOK_URL) also works with the PDF */
{
  captured.webhook.length = 0;
  const env = { ...goodEnv, MAIL_WEBHOOK_URL: 'https://e2e-mail-webhook.invalid/send' };
  delete env.BREVO_API_KEY;
  const r = await post(env, { body: { ...booking, turnstile_token: 't', booking_reference: REF + '-W' } });
  const data = JSON.parse(r.body);
  check('webhook-provider: answered 200 success:true', r.statusCode === 200 && data.success === true);
  check('webhook-provider: both mails (company + customer) captured', captured.webhook.length === 2);
  const withPdf = captured.webhook.find((m) => Array.isArray(m.attachments) && m.attachments.length > 0);
  check('webhook-provider: customer mail carries the PDF', Boolean(withPdf));
}

/* 11 — the public health endpoint reports the configuration honestly */
{
  const r = await handleBookingHealthRequest(
    { httpMethod: 'GET', headers: { host: '127.0.0.1:3000' }, queryStringParameters: {} },
    { env: goodEnv, fetchImpl }
  );
  const report = JSON.parse(r.body);
  check('health: GET /api/booking-health returns a JSON report', r.statusCode === 200);
  check('health: report shows the mail relay configured', report.configuration?.mailRelay?.configured === true);
  check('health: report shows the sheet webhook set', report.configuration?.sheetLogging?.GOOGLE_SHEETS_WEBHOOK_URL?.set === true);
  // With a production-shaped https /exec URL the verdict must be "configured"
  // (the config report performs no network calls, so no listener is needed).
  const httpsEnv = { ...goodEnv, GOOGLE_SHEETS_WEBHOOK_URL: 'https://script.google.com/macros/s/e2e/exec' };
  const r2 = await handleBookingHealthRequest(
    { httpMethod: 'GET', headers: { host: '127.0.0.1:3000' }, queryStringParameters: {} },
    { env: httpsEnv, fetchImpl }
  );
  const report2 = JSON.parse(r2.body);
  check('health: verdict says configuration is right (https /exec URL)', report2.verdict?.status === 'configured', report2.verdict?.status);
  check('health: report shows the sheet webhook valid', report2.configuration?.sheetLogging?.GOOGLE_SHEETS_WEBHOOK_URL?.looksValid === true);
}

sheetServer.close();

console.log('\n=== Booking pipeline end-to-end verification ===');
console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
