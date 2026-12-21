/**
 * Cloudflare Worker for onetutor.tech, sitting in front of GitHub Pages.
 *
 * Fixes two issues GitHub Pages can't fix on its own (it serves static files
 * only — no custom headers, no server-side rewrites):
 *
 *   1. BUG-01 / S1 / S2 — GitHub Pages sends no security headers, and with
 *      none of them the admin UI can be framed by any other site
 *      (clickjacking). This worker adds them to every response.
 *   2. BUG-05 — nested admin routes with a dynamic :id segment (batch detail,
 *      course edit/preview, live classroom) have no matching static file, so
 *      GitHub Pages 404s before the SPA ever gets a chance to render them.
 *      This worker catches those 404s and serves index.html instead, with a
 *      200 status, so the SPA's own router takes over as normal.
 *
 * SETUP (one-time, on your end — needs your Cloudflare account, not this repo):
 *   1. Add onetutor.tech as a site in Cloudflare (free plan is enough).
 *   2. Point your domain's nameservers at the two Cloudflare ones it gives
 *      you (at your domain registrar — this is the DNS cutover step and it
 *      can take a few hours to propagate).
 *   3. Re-create your existing DNS records in Cloudflare (the A/CNAME for
 *      onetutor.tech -> GitHub Pages, and whatever api.onetutor.tech already
 *      points at) with the orange "Proxied" cloud turned ON for onetutor.tech
 *      specifically (api.onetutor.tech can stay DNS-only/grey-cloud — it
 *      already sends its own headers and doesn't need this worker).
 *   4. Workers & Pages -> Create Worker -> paste this file's contents in.
 *   5. Workers & Pages -> your worker -> Triggers -> Add route:
 *      onetutor.tech/* (and www.onetutor.tech/* if that's served too).
 *
 * ROLLOUT — recommended order, since a wrong Content-Security-Policy value
 * can break login, Google Sign-In, push notifications or Razorpay checkout
 * on a live site in a way that's hard to notice except as a user complaint:
 *   - Deploy with REPORT_ONLY_CSP = true first (below). The browser logs CSP
 *     violations to the console without blocking anything, so you can click
 *     through login, admin pages, push notifications and a test checkout for
 *     a day or two and watch the console for "Content-Security-Policy"
 *     warnings before anything is actually enforced.
 *   - Once clean, flip REPORT_ONLY_CSP to false. X-Frame-Options and the
 *     frame-ancestors directive (the actual clickjacking fix) are enforced
 *     from the start either way — legitimate iframing of the admin UI was
 *     never expected, so there's nothing to break there.
 */

const REPORT_ONLY_CSP = true; // flip to false once you've verified no breakage

// Routes with a dynamic :id segment that GitHub Pages 404s on directly.
// Add to this list if more such routes show up later.
const SPA_FALLBACK_PREFIXES = [
  '/admin/batches/',
  '/admin/courses/', // covers /admin/courses/:id/edit and /:id/preview
  '/admin/live-classroom/',
];

const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'", // the actual clickjacking fix (BUG-01/S2)
  // Vite emits inline bootstrap scripts and the app injects style attributes
  // in plenty of places, hence 'unsafe-inline' on both — tightening further
  // would need a nonce/hash-based build step, which is a bigger change than
  // this worker. Razorpay's checkout script is loaded dynamically at
  // checkout time; Google Identity Services is the sign-in button.
  "script-src 'self' 'unsafe-inline' https://accounts.google.com https://apis.google.com https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
  "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com",
  // Cloudinary for uploaded course/media images, Google for OAuth avatars.
  "img-src 'self' data: blob: https://res.cloudinary.com https://*.googleusercontent.com",
  "media-src 'self' https://res.cloudinary.com",
  // The API, Google Identity/Firebase (push notification registration), and
  // Razorpay's APIs (checkout + webhooks round-trip through the browser).
  "connect-src 'self' https://api.onetutor.tech https://accounts.google.com https://apis.google.com " +
    "https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com https://fcm.googleapis.com " +
    "https://*.razorpay.com",
  "frame-src 'self' https://accounts.google.com https://*.razorpay.com",
  "worker-src 'self'",
  "object-src 'none'",
].join('; ');

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let response = await fetch(request);

    // BUG-05: nested dynamic-route 404 -> serve the SPA shell instead.
    if (response.status === 404 && SPA_FALLBACK_PREFIXES.some((p) => url.pathname.startsWith(p))) {
      const indexUrl = new URL('/', url);
      const indexResponse = await fetch(new Request(indexUrl.toString(), request));
      response = new Response(indexResponse.body, {
        status: 200,
        statusText: 'OK',
        headers: indexResponse.headers,
      });
    }

    const headers = new Headers(response.headers);
    headers.set('X-Frame-Options', 'DENY');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    headers.set(REPORT_ONLY_CSP ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy', CSP);

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
