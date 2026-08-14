import path from 'node:path';
import { spawn } from 'node:child_process';
import { config } from '../src/config/index.js';

// Cloudflare Turnstile on MedEx detects the CDP automation signal that Playwright attaches
// to any browser it drives, so the challenge inside an automated context never resolves —
// it sits on "Verifying..." forever with nothing to click, no matter which browser binary
// (Chromium, Edge, or Chrome) is behind it (see docs/ARCHITECTURE.md / SPEC.md Open Risks).
// The only way to get a cf_clearance cookie is to solve it in a genuinely non-automated
// browser, then let the automated session reuse that cookie from the same profile directory.
// This MUST be the same browser family the automated session launches (see browser.ts'
// `channel`) — a User-Agent mismatch between the browser that solved the challenge and the
// one presenting the resulting cookie can itself get flagged.

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const profileDir = path.resolve(config.BROWSER_PROFILE_DIR);

console.log(`Launching a plain (non-automated) Chrome window against the scraper's profile:\n  ${profileDir}`);
console.log('Solve the "Security Check" challenge if it appears, then just close the window.');
console.log('Do not run any crawl command while this window is open (same profile dir).');

const child = spawn(CHROME_PATH, ['--user-data-dir=' + profileDir, 'https://medex.com.bd/brands?alpha=a&page=1'], {
  detached: false,
  stdio: 'ignore',
});

child.on('exit', () => {
  console.log('Chrome window closed. Cookie state saved to the shared profile — you can run the crawler now.');
});
