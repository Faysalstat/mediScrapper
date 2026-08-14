#!/usr/bin/env bash
# Full bootstrap crawl: discover every brand (all 26 letters), fetch every brand's detail
# page, then fetch every discovered generic's detail page. Each stage is resumable, so a
# CAPTCHA-forced pause or transient crash just needs the same command re-run with --resume.
set -uo pipefail
cd "$(dirname "$0")/.."

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

log "=== Stage 1: full listing discovery crawl (all letters) ==="
for attempt in 1 2 3; do
  npx tsx src/cli/index.ts crawl listing --resume
  code=$?
  if [ $code -eq 0 ]; then
    log "Listing crawl finished cleanly."
    break
  fi
  log "Listing crawl exited with code $code (attempt $attempt/3) — likely a CAPTCHA pause. Retrying in 60s..."
  sleep 60
done

log "=== Stage 2: full detail crawl (every brand) ==="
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

log "=== Full crawl workflow finished ==="
