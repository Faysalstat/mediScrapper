export const MEDEX_BASE_URL = 'https://medex.com.bd';

export const ALPHABET = 'abcdefghijklmnopqrstuvwxyz'.split('');

export const CAPTCHA_POLL_INTERVAL_MS = 5000;

// MedEx wraps Cloudflare Turnstile in its own custom-branded page (title "Security Check |
// MedEx", served at /captcha-challenge, HTTP 200 — not Cloudflare's generic interstitial),
// so both the generic Cloudflare markers AND MedEx's own markers must be checked.
export const CAPTCHA_TITLE_MARKERS = ['just a moment', 'attention required', 'security check'];
export const CAPTCHA_SELECTOR_MARKERS = [
  '#challenge-running',
  'div.cf-turnstile',
  '#cf-challenge-running',
  '.cf-challenge',
  '.captcha-container',
  '#captchaForm',
];
export const CAPTCHA_URL_MARKERS = ['/captcha-challenge', '/captcha-verify'];
export const CAPTCHA_HTTP_STATUS_MARKERS = [403, 503];
