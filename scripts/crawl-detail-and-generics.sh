#!/usr/bin/env bash
# Stage 2 + 3 only: listing discovery (Stage 1) is already complete (25,282 brands).
# This fetches full detail pages for every not-yet-synced brand, then enriches generics
# with drug class / monograph data. Both stages resume cleanly if interrupted.
set -uo pipefail
cd "$(dirname "$0")/.."

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

log "=== Stage 2: full detail crawl (every not-yet-synced brand) ==="
for attempt in 1 2 3 4 5 6 7 8; do
  npx tsx src/cli/index.ts crawl detail --limit=100000 --resume
  code=$?
  if [ $code -eq 0 ]; then
    log "Detail crawl finished cleanly."
    break
  fi
  log "Detail crawl exited with code $code (attempt $attempt/8) — likely a CAPTCHA pause. Retrying in 120s..."
  sleep 120
done

log "=== Stage 3: generic detail crawl (drug class / monograph enrichment) ==="
for attempt in 1 2 3; do
  npx tsx src/cli/index.ts crawl generics --resume
  code=$?
  if [ $code -eq 0 ]; then
    log "Generic crawl finished cleanly."
    break
  fi
  log "Generic crawl exited with code $code (attempt $attempt/3) — likely a CAPTCHA pause. Retrying in 60s..."
  sleep 60
done

log "=== Stage 2+3 workflow finished ==="
