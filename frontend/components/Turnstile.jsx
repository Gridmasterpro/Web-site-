import React, { useEffect, useRef } from "react";

/**
 * Cloudflare Turnstile — privacy-friendly human check for the booking form.
 *
 * Renders nothing unless VITE_TURNSTILE_SITE_KEY is set at build time. For
 * production, the owner must create a free Turnstile widget
 * (dash.cloudflare.com → Turnstile) and set both values below; the backend
 * refuses external booking side effects when its secret is missing:
 *   VITE_TURNSTILE_SITE_KEY=<site key>   (frontend, build-time)
 *   TURNSTILE_SECRET=<secret key>        (backend, host env — verified
 *                                         server-side in backend/handleBooking.mjs)
 *
 * The token is single-use and expires after ~5 minutes; the backend rejects
 * the booking (403) when the secret is configured but the token is missing or
 * invalid, which is what stops the booking endpoint being used as an open
 * e-mail relay.
 */

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js";
let scriptPromise = null;

function loadScript() {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => resolve(); // never block the form on a CDN failure
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

export function turnstileSiteKey() {
  try {
    return (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_TURNSTILE_SITE_KEY) || "";
  } catch {
    return "";
  }
}

export default function Turnstile({ onToken }) {
  const ref = useRef(null);
  const siteKey = turnstileSiteKey();

  useEffect(() => {
    if (!siteKey || !ref.current) return;
    let widgetId = null;
    let cancelled = false;
    loadScript().then(() => {
      if (cancelled || !window.turnstile || !ref.current) return;
      widgetId = window.turnstile.render(ref.current, {
        sitekey: siteKey,
        callback: (token) => onToken && onToken(token),
        "expired-callback": () => onToken && onToken(""),
        "error-callback": () => onToken && onToken(""),
      });
    });
    return () => {
      cancelled = true;
      if (widgetId !== null && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          /* widget already gone */
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey]);

  if (!siteKey) return null;
  return <div ref={ref} className="flex justify-center" aria-label="Human verification" />;
}
