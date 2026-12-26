import test from 'node:test';
import assert from 'node:assert/strict';

import { handleBookingRequest, validateBooking } from '../backend/handleBooking.mjs';
import { sendBookingMail } from '../backend/mailProvider.mjs';
import { handleBookingHealthRequest } from '../backend/bookingHealth.mjs';
import { renderCustomerConfirmationMail } from '../backend/confirmationMail.mjs';

const BOOKING = {
  booking_reference: 'GM-SR-900001',
  turnstile_token: 'test-token',
  customer_name: 'Security Test',
  customer_phone: '9391103814',
  customer_email: 'security-regression@example.com',
  property_location: 'Hyderabad',
  purpose: 'Home (Residential)',
  service_required: 'Full Package',
  scheduled_date: '2026-10-03',
  time_slot: '09:00 AM - 11:00 AM',
  notes: 'Regression test',
};

const postEvent = (booking, overrides = {}) => ({
  httpMethod: 'POST',
  headers: { 'x-forwarded-for': '198.51.100.200' },
  body: JSON.stringify(booking),
  ...overrides,
});

const captchaResult = (success = true) => ({
  status: 200,
  ok: true,
  json: async () => ({ success }),
  text: async () => JSON.stringify({ success }),
});

test('booking side effects fail closed when Turnstile is not configured', async () => {
  let calls = 0;
  const res = await handleBookingRequest(postEvent(BOOKING), {
    env: { RESEND_API_KEY: 're_test' },
    fetchImpl: async () => {
      calls += 1;
      return captchaResult();
    },
  });
  assert.equal(res.statusCode, 403);
  assert.equal(calls, 0);
  assert.match(JSON.parse(res.body).error, /not configured/i);
});

test('an invalid Turnstile token prevents every provider call', async () => {
  let calls = 0;
  const res = await handleBookingRequest(postEvent(BOOKING), {
    env: { RESEND_API_KEY: 're_test', TURNSTILE_SECRET: 'test-secret' },
    fetchImpl: async () => {
      calls += 1;
      return captchaResult(false);
    },
  });
  assert.equal(res.statusCode, 403);
  assert.equal(calls, 1, 'only the CAPTCHA verification was attempted');
});

test('a foreign Origin is rejected before CAPTCHA or provider work', async () => {
  let calls = 0;
  const res = await handleBookingRequest(
    postEvent(BOOKING, {
      headers: { origin: 'https://attacker.example', host: 'grid.example', 'x-forwarded-for': '198.51.100.201' },
    }),
    {
      env: { RESEND_API_KEY: 're_test', TURNSTILE_SECRET: 'test-secret' },
      fetchImpl: async () => {
        calls += 1;
        return captchaResult();
      },
    }
  );
  assert.equal(res.statusCode, 403);
  assert.equal(calls, 0);
});

test('field limits and UTF-8 byte limits are enforced', () => {
  assert.match(validateBooking({ ...BOOKING, notes: 'x'.repeat(2001) }), /too long/i);
  const huge = { ...BOOKING, notes: '🙂'.repeat(9000) };
  const raw = JSON.stringify(huge);
  assert.ok(raw.length <= 32 * 1024, 'the test must distinguish characters from bytes');
  assert.ok(Buffer.byteLength(raw, 'utf8') > 32 * 1024);
  return handleBookingRequest(postEvent(huge, { body: raw }), { env: {} }).then((res) => {
    assert.equal(res.statusCode, 413);
  });
});

test('provider payloads cannot override keys or receive CAPTCHA metadata', async () => {
  let sent;
  await sendBookingMail({
    booking: { ...BOOKING, access_key: 'attacker-key', _honey: 'bot', turnstile_token: 'do-not-forward' },
    env: { WEB3FORMS_KEY: 'configured-key' },
    fetchImpl: async (url, init) => {
      sent = JSON.parse(init.body);
      return { ok: true, status: 200, text: async () => '{}' };
    },
  });
  assert.equal(sent.access_key, 'configured-key');
  assert.equal(sent.turnstile_token, undefined);
  assert.equal(sent._honey, undefined);
  assert.equal(sent.customer_name, 'Security Test');
});

test('public health responses hide deployment and secret diagnostics', async () => {
  const res = await handleBookingHealthRequest(
    { httpMethod: 'GET', queryStringParameters: { selftest: '1', key: 'wrong' } },
    {
      env: {
        HEALTH_CHECK_KEY: 'correct-key',
        GOOGLE_SHEETS_WEBHOOK_URL: 'https://script.google.com/macros/s/abc/exec',
        GOOGLE_SHEETS_SECRET: 'super-secret',
        BREVO_API_KEY: 'xkeysib-secret',
        VERCEL_ENV: 'preview',
        VERCEL_GIT_COMMIT_SHA: 'abcdef1234567890',
      },
      fetchImpl: async () => {
        throw new Error('must not call an external service');
      },
    }
  );
  const body = JSON.parse(res.body);
  assert.deepEqual(body.deployment, {});
  assert.equal(body.selftest.attempted, false);
  assert.equal(body.configuration.mailRelay.provider, undefined);
  assert.equal(body.configuration.mailRelay.providerKey, undefined);
  assert.equal(body.configuration.sheetLogging.GOOGLE_SHEETS_SECRET.fingerprint, undefined);
  assert.equal(body.configuration.sheetLogging.GOOGLE_SHEETS_WEBHOOK_URL.value, undefined);
  assert.ok(!JSON.stringify(body).includes('super-secret'));
});

test('confirmation subjects cannot contain header control characters', () => {
  const mail = renderCustomerConfirmationMail({
    ...BOOKING,
    customer_name: 'Security Test\r\nBcc: attacker@example.com',
  });
  assert.doesNotMatch(mail.subject, /[\r\n]/);
});
