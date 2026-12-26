/**
 * Grid Master — Customer Booking Sheet Logger   (version 3)
 * ==========================================================
 * Paste this whole file into the Apps Script editor that is bound to your
 * Google Sheet (Extensions → Apps Script), replacing anything already there.
 * Full click-by-click setup is in ../customer-bookings-sheet-setup.md.
 *
 * What it does
 * ------------
 * Your website's backend POSTs one JSON booking per customer to the URL this
 * script is deployed at. doPost() appends it as a new row at the bottom of
 * the "Bookings" sheet, creating the header row the first time it runs.
 * Nothing else on your site changes — this script only ever receives data,
 * it never calls back into your website.
 *
 * Security hardening in version 3
 * -------------------------------
 *  1. Fail closed when SHARED_SECRET is unset; accept the secret only in the
 *     JSON body and compare it without an early-exit string comparison.
 *  2. `mode:"ping"` — an authenticated dry run. Use
 *     /api/booking-health?selftest=1&key=<HEALTH_CHECK_KEY> to prove the chain
 *     WITHOUT adding a junk row to your sheet.
 *  3. Display-only secret fingerprints help diagnose mismatches without
 *     revealing either secret; they are not used as the authentication check.
 *  4. Defence-in-depth formula neutralisation and minimal public doGet output.
 *  5. `setupBookingSheet()` — run once to create the sheet and headers.
 */

const SHEET_NAME = 'Bookings';
const SCRIPT_VERSION = 3;

const COLUMNS = [
  ['timestamp', 'Received At'],
  ['booking_reference', 'Booking Reference'],
  ['customer_name', 'Customer Name'],
  ['customer_phone', 'Phone Number'],
  ['customer_email', 'Email Address'],
  ['property_location', 'Property Address'],
  ['purpose', 'Purpose'],
  ['service_required', 'Service Required'],
  ['lead_engineer', 'Lead Engineer'],
  ['scheduled_date', 'Scheduled Audit Date'],
  ['time_slot', 'Time Slot'],
  ['notes', 'Special Notes'],
  ['selected_equipment', 'Selected Equipment'],
  ['equipment_package_total', 'Equipment Package Total'],
  ['source_ip', 'Source IP'],
];

/* ------------------------------------------------------------------ *
 * Entry points
 * ------------------------------------------------------------------ */

function doPost(e) {
  try {
    var payload = {};
    try {
      payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    } catch (parseError) {
      return respond({ ok: false, error: 'Request body was not valid JSON.', version: SCRIPT_VERSION });
    }

    // The secret arrives ONLY in the JSON body. It is deliberately not
    // accepted as a ?secret= query parameter: query strings leak into proxy
    // and server logs, referrers, and screenshots.
    var provided = payload.secret;

    var expected = PropertiesService.getScriptProperties().getProperty('SHARED_SECRET');
    var expectedFingerprint = fingerprint(expected);

    // Fail closed: without a SHARED_SECRET property the /exec URL would be an
    // unauthenticated write endpoint for anyone who learns it. Refuse every
    // write until the owner sets the property (Project Settings → Script
    // properties → add SHARED_SECRET).
    if (!expected) {
      return respond({
        ok: false,
        error: 'Server misconfigured: SHARED_SECRET is not set.',
        version: SCRIPT_VERSION,
        hint: 'In the Apps Script editor open Project Settings → Script properties and add SHARED_SECRET (same value as GOOGLE_SHEETS_SECRET on the website host), then redeploy.',
      });
    }

    if (!secretsEqual(provided, expected)) {
      return respond({
        ok: false,
        error: 'Invalid secret.',
        version: SCRIPT_VERSION,
        secretConfigured: true,
        secretFingerprint: expectedFingerprint,
        receivedFingerprint: fingerprint(provided),
        hint:
          'The SHARED_SECRET script property does not match GOOGLE_SHEETS_SECRET in Vercel. ' +
          'Make both identical (no quotes, no trailing spaces) and redeploy the site.',
      });
    }

    // ---- Dry run: prove the chain works without writing a row -------------
    if (payload.mode === 'ping') {
      var probe = getOrCreateSheet();
      return respond({
        ok: true,
        mode: 'ping',
        version: SCRIPT_VERSION,
        spreadsheetName: probe.getParent().getName(),
        sheetName: probe.getName(),
        dataRows: Math.max(0, probe.getLastRow() - 1),
        secretConfigured: Boolean(expected),
        secretFingerprint: expectedFingerprint,
        message: 'Connection is healthy. No row was written (ping mode).',
      });
    }

    // ---- Real booking ------------------------------------------------------
    var booking = payload.booking && typeof payload.booking === 'object' ? payload.booking : payload;
    var sheet = getOrCreateSheet();
    var row = COLUMNS.map(function (column) {
      var key = column[0];
      if (key === 'timestamp') return booking.timestamp || new Date().toISOString();
      var value = booking[key] === undefined || booking[key] === null ? '' : String(booking[key]);
      // Never persist a raw client-supplied IP, even if this endpoint is called
      // directly instead of through the hardened website backend.
      if (key === 'source_ip') return /^ip:[a-f0-9]{8}$/.test(value) ? value : '';
      // Defence-in-depth against spreadsheet formula injection: a cell
      // starting with =, +, -, @, tab or CR becomes a live formula in Sheets /
      // Excel. The website backend already sanitises, but never trust the
      // caller — neutralise here too.
      return /^[=+\-@\t\r]/.test(value) ? "'" + value : value;
    });
    sheet.appendRow(row);

    return respond({
      ok: true,
      mode: 'append',
      version: SCRIPT_VERSION,
      sheetName: sheet.getName(),
      rowNumber: sheet.getLastRow(),
      secretFingerprint: expectedFingerprint,
    });
  } catch (error) {
    return respond({
      ok: false,
      version: SCRIPT_VERSION,
      error: String(error && error.message ? error.message : error),
      hint: 'Open the Apps Script editor → Executions for the full stack trace.',
    });
  }
}

/**
 * Lets you open the deployment URL in a browser to confirm it is alive.
 * If you see this JSON when you paste the /exec URL into a browser tab while
 * signed OUT (or in an incognito window), the deployment access setting is
 * correct. If you see a Google sign-in page instead, re-deploy with
 * "Who has access" = Anyone.
 */
function doGet() {
  // Deliberately minimal: anyone who opens the /exec URL in a browser sees
  // only that the logger is alive. No spreadsheet name, row count, or secret
  // fingerprint — those are internal details that help an attacker.
  return respond({
    ok: true,
    version: SCRIPT_VERSION,
    message: 'Grid Master booking logger is running.',
  });
}

/* ------------------------------------------------------------------ *
 * One-time helper — run this from the editor after pasting the script
 * ------------------------------------------------------------------ */

/**
 * Select `setupBookingSheet` in the editor's function dropdown and press Run.
 * It creates the Bookings sheet with headers, writes then deletes a test row
 * to prove the script has permission, and logs the secret fingerprint.
 */
function setupBookingSheet() {
  var sheet = getOrCreateSheet();
  sheet.appendRow(COLUMNS.map(function () { return ''; }));
  sheet.deleteRow(sheet.getLastRow());

  var expected = PropertiesService.getScriptProperties().getProperty('SHARED_SECRET');
  Logger.log('Sheet ready: "%s" → tab "%s"', sheet.getParent().getName(), sheet.getName());
  Logger.log('SHARED_SECRET configured: %s', expected ? 'yes' : 'NO — set it in Project Settings → Script properties');
  Logger.log('Secret fingerprint: %s  (must equal the one shown by /api/booking-health)', fingerprint(expected));
  return 'OK';
}

/* ------------------------------------------------------------------ *
 * Internals
 * ------------------------------------------------------------------ */

function getOrCreateSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error(
      'This script is not bound to a spreadsheet. Open your Google Sheet and use Extensions → Apps Script ' +
        'to create the script, rather than creating a standalone script at script.google.com.'
    );
  }
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(COLUMNS.map(function (column) { return column[1]; }));
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, COLUMNS.length).setFontWeight('bold');
  }
  return sheet;
}

/**
 * Compare two secrets without returning at the first differing character.
 * Both strings are scanned to their maximum length; the length difference is
 * folded into the accumulator. This is hardening for the Apps Script runtime,
 * which does not expose Node's timingSafeEqual API.
 */
function secretsEqual(provided, expected) {
  var a = provided === undefined || provided === null ? '' : String(provided);
  var b = expected === undefined || expected === null ? '' : String(expected);
  var length = Math.max(a.length, b.length);
  var diff = a.length ^ b.length;
  for (var i = 0; i < length; i++) {
    var aCode = i < a.length ? a.charCodeAt(i) : 0;
    var bCode = i < b.length ? b.charCodeAt(i) : 0;
    diff |= aCode ^ bCode;
  }
  return diff === 0;
}

/**
 * FNV-1a (32-bit). Identical implementation to `fingerprint()` in
 * server/sheetLogger.mjs. This is only a display/diagnostic fingerprint;
 * authentication always uses the full secret comparison above.
 */
function fingerprint(value) {
  var text = value === undefined || value === null ? '' : String(value);
  if (!text) return 'none';
  var hash = 0x811c9dc5;
  for (var i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  var hex = hash.toString(16);
  while (hex.length < 8) hex = '0' + hex;
  return hex;
}

function respond(data) {
  // ContentService web apps cannot set a custom HTTP status code; the JSON
  // body's `ok` field is what the caller actually checks.
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
