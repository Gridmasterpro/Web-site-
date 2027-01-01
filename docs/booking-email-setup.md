# Booking e-mails — full setup guide

This guide covers the three mails/files around every booking:

1. **Booking notification → your company inbox** (always wanted).
2. **Thank-you confirmation → the customer**, sent from your company with the
   **official booking receipt attached as a branded PDF** (needs Path B).
3. **PDF receipt download** in the customer's browser (works everywhere, no
   setup at all).

> One-time note for the repository layout: file paths changed when the repo
> was reorganised. The booking engine now lives in `frontend/lib/`, the mail
> senders in `backend/`, and the shared PDF receipt builder in `shared/`.

---

## What happens on every booking

The booking engine (`frontend/lib/bookingMail.js`) tries the relays in order
and reports **exactly** what happened — no guessing:

1. **The site's own relay** — `/api/booking` (Vercel) or
   `/.netlify/functions/booking` (Netlify). Same-origin, no activation, no CORS,
   no ad-blocker surface. Sends through *your* mail provider, and also sends
   the **customer confirmation mail with the PDF receipt attached** when the
   provider supports it (all recommended providers do).
2. **FormSubmit** — first as `multipart/form-data` (no CORS preflight), then as
   JSON. The JSON answer is parsed: `success:true` is a real delivery,
   `"needs Activation"` is reported as such instead of being called a success.
   (This relay can only reach your inbox — it cannot mail the customer.)
3. **No relay reachable** — the booking is **saved in tab-scoped
   `sessionStorage`** (not persistent `localStorage`) and re-sent after a
   reload in the same tab, when the connection returns, or with the **Retry
   automatic send** button on the confirmation screen. Queued entries expire
   after seven days. The screen also offers:
   * **Send this booking by e-mail** — opens the visitor's own mail app with the
     whole booking pre-filled and addressed to `contactgridmaster@gmail.com`;
   * **WhatsApp / Call** — pre-filled with the reference, date and slot.

Nothing is ever reported as "sent" unless a relay confirmed it.

---

## Recommended setup: FormSubmit-only (mail) + own backend (sheet)

Chosen configuration for this site (decided 2027-01-01): **FormSubmit delivers
the mails; the site's own backend only logs bookings to the Google Sheet.**

### Environment variables on the host (Vercel → Settings → Environment Variables)

| Variable | Keep/Remove | Why |
|---|---|---|
| `GOOGLE_SHEETS_WEBHOOK_URL` | **KEEP** (must end in `/exec`) | The backend logs the booking to the sheet |
| `GOOGLE_SHEETS_SECRET` | **KEEP** | Shared secret the Apps Script checks |
| `TURNSTILE_SECRET` | **KEEP** | Server-side human check (fail-closed) |
| `VITE_TURNSTILE_SITE_KEY` | **KEEP** (+ **redeploy** after changing — build-time) | Renders the Turnstile widget |
| `BREVO_API_KEY` / `RESEND_API_KEY` / `SENDGRID_API_KEY` / `WEB3FORMS_KEY` / `MAIL_WEBHOOK_URL` | **REMOVE** (or leave empty) | With no provider the relay answers 501 after logging the sheet, and the browser goes straight to FormSubmit |
| `MAIL_TO` / `MAIL_FROM` | optional | Unused without a provider |

### How a booking then flows

1. Browser POSTs to `/api/booking` → backend validates + verifies Turnstile →
   writes the sheet row → answers `501 {configured:false, logged:true}`.
2. The browser immediately POSTs the same booking to
   `https://formsubmit.co/ajax/contactgridmaster@gmail.com` (multipart first —
   no CORS preflight — then JSON) → the mail lands in the company inbox.
3. The receipt screen reports each stage honestly.

### Requirements for this mode

- **Vercel Deployment Protection must be OFF** (Settings → Deployment
  Protection → Vercel Authentication → Disabled). If it is on, *every* request
  — including `/api/booking` — is answered by a Vercel login page with a
  bare HTTP 403 before the app's code ever runs. That is a message-less 403;
  the app's own 403s always carry a JSON explanation.
- **FormSubmit activation**: the one-time "Activate Form" mail to
  `contactgridmaster@gmail.com` must have been clicked (already done for this
  inbox — FormSubmit deliveries were received on 2026-12-26).
- **The visitor's browser must reach `formsubmit.co`**: ad-blockers / privacy
  extensions that block it produce the "Blocked" line on the receipt. The
  mail-app / WhatsApp / Call fallback buttons always work.
- **Expectation**: FormSubmit can only mail the company inbox. Customer
  thank-you mails with the attached PDF receipt are **not** possible in this
  mode; the customer still gets the receipt via the in-browser download.

### Verify

- Public config: `https://<production-domain>/api/booking-health` → JSON with
  `sheetLogging` set/valid and `mailRelay.configured: false`.
- Live pipeline (needs `HEALTH_CHECK_KEY`): add `?selftest=1&key=...`
  (`&fulltest=1` sends one labelled test booking through every stage).

### 📄 The PDF receipt

* On the confirmation screen the customer can **Download Official Receipt
  (PDF)** — a branded A4 receipt with their reference, contact details, the
  scheduled site-visit date/time, the lead engineer, and any selected
  equipment package. It is generated on the fly in the browser by
  `shared/bookingPdf.mjs` — no downloads library, works offline.
* When Path B below is configured, the **same renderer** produces the copy
  attached to the customer's thank-you mail, so the two always match.

### ✉️ The customer confirmation mail

With a working provider (Path B) the customer immediately receives a mail
**from your company** titled

> *Thank you {name} — Booking Confirmed [GM-SR-123456] — site visit on {date}*

It states which team member visits, the date and time slot, the property
address, what to keep ready, what happens next — and attaches the PDF receipt.
The confirmation screen tells the customer the mail is on its way.

Free kill switch: set `CUSTOMER_CONFIRMATION_EMAIL=off` and redeploy.

---

## ✅ Finish the setup (choose one path)

### Path A — 30 seconds, free: activate FormSubmit (do this even if you also do B)

1. Open the live site and submit **one** test booking (any details will do).
2. Open `contactgridmaster@gmail.com` and search for the mail from **formsubmit.co** —
   subject **"Activate Form"**. Check **Spam / Promotions** as well.
3. Click the activation link in that mail once.
4. Submit another test booking. The confirmation screen now shows
   **"Solar Booking Submitted Successfully!"** and the mail arrives.

> The activation is tied to that exact address. If `COMPANY_INFO.email` is ever
> changed in `frontend/data/solarData.js`, the new address needs its own activation.
>
> FormSubmit can only mail **you** — the customer confirmation + PDF (Path B)
> cannot work through it.

### Path B — permanent: send from your own mail account (recommended)

Add the mail-provider variables on your host and every booking is sent from that
provider — there is no activation link at all. This is also what unlocks the
**customer thank-you mail with the PDF receipt**.

**Brevo (recommended, free 300 mails/day, works with your Gmail as sender)**

1. Create a free account at <https://brevo.com>.
2. Verify your sender (one-time, so customer mails show your brand, not
   "via brevo.com"):
   **Senders, Domains & Dedicated IPs → Senders → Add a sender** → use your
   Gmail address (e.g. `contactgridmaster@gmail.com`) and click the
   verification link Brevo e-mails to it.
3. Copy an API key: **SMTP & API → API Keys → Generate a new API key**.
4. Vercel → your project → **Settings → Environment Variables** → add:
   * `BREVO_API_KEY` = the key you just created
   * `MAIL_FROM` = `Grid Master Solar Systems <contactgridmaster@gmail.com>`
     (the address must be the verified sender from step 2)
   * `MAIL_TO` = `contactgridmaster@gmail.com` (where booking notifications go)
5. **Redeploy** (Deployments → ⋯ → Redeploy) so the function picks the variables up.
6. Submit a test booking **with your own e-mail as the customer address**:
   * your inbox gets the booking notification (from the `brevo` relay), and
   * the customer address gets the thank-you mail **with the PDF receipt
     attached** — check Spam the first time and mark it "Not spam".

**Alternatives** (also cancel-capable of customer confirmations):

* **Resend** — free 100 mails/day. The default `onboarding@resend.dev` sender
  can only mail *your own* inbox; to reach customers you must add and verify a
  domain you own in Resend first. Set `RESEND_API_KEY` + `MAIL_FROM`.
* **SendGrid** — free 100 mails/day; verify a single sender under *Settings →
  Sender Authentication*. Set `SENDGRID_API_KEY` + `MAIL_FROM`.
* **Web3Forms** — `WEB3FORMS_KEY`: mails bookings to your inbox with zero
  sender setup, but **cannot** e-mail the customer (no confirmation, no PDF).
* **Any webhook** — `MAIL_WEBHOOK_URL`: receives the booking + rendered mail +
  base64 PDF so you can forward it any way you like.

All variables are documented inline in [`.env.example`](../.env.example).

> **Security requirement for the first-party relay:** set both
> `VITE_TURNSTILE_SITE_KEY` (build-time) and `TURNSTILE_SECRET` (host) before
> enabling mail or sheet side effects. Requests without a valid token receive
> 403; an unset secret does not disable the check. Set `HEALTH_CHECK_KEY` for
> authenticated diagnostics.

> Sanity check any time: open `/api/booking` on the deployed site. It answers
> `{"success":false,"configured":false,...}` (HTTP 501) when no provider is set,
> and `405` when the variables are live — that is the healthy answer for a GET.

### Path C — no third party at all

If you would rather not use a mail API, point `MAIL_WEBHOOK_URL` at a Google Apps
Script bound to your Gmail account: it can send the mail *and* append every
booking to a Google Sheet that you own.

---

## 📬 Recovering bookings that were lost before the relay fix

FormSubmit keeps every submission it received for **30 days**, even the ones it
did not deliver, and exposes them through a free archive API (5 calls/day):

1. Activate the form first (Path A).
2. Call (replace the address with yours):

   ```bash
   curl "https://formsubmit.co/api/get-submissions/YOUR_API_KEY/contactgridmaster@gmail.com"
   ```

   The API key is e-mailed to you when the form is activated. Each entry carries
   the full field list, so every missed booking can be recovered by hand.

Also worth checking while you are in Gmail: **Spam**, **Promotions**, and the
*All Mail* tab for anything from `formsubmit.co`, and consider adding a filter so
that sender always lands in the inbox.

---

## Troubleshooting the customer confirmation

The `/api/booking` answer carries a `customerMail` object so you can see
exactly what happened (visible in the browser's Network tab after a booking):

| `customerMail.status` | Meaning | Fix |
| --------------------- | ------- | --- |
| `sent` | Thank-you mail + PDF were handed to the provider | Nothing — check Spam on the customer side |
| `failed` | The provider refused it (e.g. sender not verified) | Finish the sender verification for your provider (Path B, step 2) |
| `failed` **and** your authenticated health page (`/api/booking-health?mailtest=1&key=<HEALTH_CHECK_KEY>`) mentions "Authorized IPs" | Your Brevo account has the **Authorized IPs** lock on; Vercel calls from thousands of rotating IPs and can never be whitelisted | Open https://app.brevo.com/security/authorised_ips and **disable** IP authorization, wait a minute, re-test |
| `unsupported` | Web3Forms is configured | It cannot mail customers — switch to Brevo/Resend/SendGrid |
| `disabled` | `CUSTOMER_CONFIRMATION_EMAIL=off` | Remove the variable or set `on` |
| `skipped` | No usable customer e-mail on the booking | The form already requires a valid e-mail |

The booking notification to you is **never** blocked by a confirmation failure.
Provider error text is not returned to the browser; use the authenticated
health diagnostics to inspect configuration without exposing secrets.

---

## Verifying everything locally

```bash
npm install
npm run dev          # http://localhost:3000  → Book Now → submit a test booking
npm test             # booking-mail engine + PDF + confirmation unit tests
npm run build
```

The confirmation screen always states which relay answered, and the
**Show delivery details** link lists every attempt (`company relay`, `formsubmit
(multipart)`, `formsubmit (json)`) with its HTTP status and the relay's own
message — that is the fastest way to see what your network is doing.

### Known issue: FormSubmit global outage (2026-12-07 → at least 2027-01-01)

Third-party monitoring and independent health checks report formsubmit.co
unreachable (HTTP 521, then DNS `Could not resolve host` on 2026-12-30 and
`ERR_NAME_NOT_RESOLVED` on 2027-01-01). Messages POSTed while the relay is
down are **never queued** by FormSubmit — they do not arrive later.

This site compensates: failed deliveries are queued in the visitor's tab and
retried automatically (`drainQueue`), so bookings auto-send when FormSubmit
recovers. The sheet logger is unaffected (it never touches FormSubmit).

**Drop-in alternative with identical behavior, verified live:** set
`WEB3FORMS_KEY` in the host env (one free key from web3forms.com). Mails go
through the site's own backend to `MAIL_TO`/the key's inbox — no activation,
no ad-blocker surface, no FormSubmit dependency. Customer PDF confirmations
stay unsupported in this mode, exactly as with FormSubmit-only. FormSubmit
remains the automatic browser fallback once it is reachable again.

## Provider decision (2027-01-01): Brevo — superseding the FormSubmit-only note above

Comparison Web3Forms vs Brevo for this site (bookings are sent from the
serverless backend, not the browser):

- **Web3Forms**: the free plan is client-side only; server-side POSTs are
  rejected with `403 "Pro plan is required"` unless a paid plan + IP
  whitelisting is configured. Even paid, it cannot choose recipients (no
  customer mails) and takes no attachments (no PDF receipts). Disqualified.
- **Brevo**: free 300 mails/day, native server-side API, supports attachments
  and arbitrary recipients — company notification AND customer confirmation
  with the PDF receipt. Proven working on this project (2026-10-08 mails and
  sheet rows). Chosen.

The Brevo "API keys will be marked inactive" notice results from account
inactivity since 2026-10-09 (bookings stopped flowing for hosting reasons).
Recovery: regenerate the API key in Brevo, re-verify the sender, update
`BREVO_API_KEY` on the host, redeploy. Regular booking traffic keeps the
account active.

Resilience chain: Brevo (server) → FormSubmit browser fallback (when
reachable) → mail-app / WhatsApp / call buttons. The sheet logger runs
independently of all mail providers.
