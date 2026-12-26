/**
 * Vercel serverless function: GET /api/booking-health
 *
 * Diagnosis of the booking → Google Sheet pipeline. The public response is
 * limited to non-sensitive configuration status. Add `?selftest=1&key=...`
 * (and the other action flags) with HEALTH_CHECK_KEY to run authenticated
 * diagnostics. Secrets are never included; sensitive fingerprints, key tails,
 * deployment details and action results require that key.
 */

import { handleBookingHealthRequest } from '../backend/bookingHealth.mjs';

export default async function handler(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
  const queryStringParameters = Object.fromEntries(url.searchParams.entries());

  const result = await handleBookingHealthRequest(
    { httpMethod: req.method, headers: req.headers || {}, queryStringParameters },
    { env: process.env }
  );

  res.status(result.statusCode);
  Object.entries(result.headers).forEach(([key, value]) => res.setHeader(key, value));
  res.send(result.body);
}
