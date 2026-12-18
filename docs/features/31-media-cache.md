# Feature 31 — Media cache and 500 MB packs

**Branch:** `feat/media-cache`
**Status:** ✅ implemented & tested
**Migration:** none · **New dependencies:** none · **Server config:** nginx (outside the repo)

## Goal

The owner wants 500 MB packs and a couple of game nights a month on Supabase's free plan.
The free plan has **1 GB of storage** and **5 GB of egress a month**. Every device downloads the
media it shows, so a game is about 8 devices × the pack's played media: ~1.5 GB for a 200 MB
pack, ~4 GB for 500 MB. The owner keeps one pack at a time.

## What changed

- **Media cache:**
  - nginx on the production server serves `https://jep.samoilenko.engineer/media/<path>` from
    `https://<project>.supabase.co/storage/v1/object/public/game-media/<path>` through
    `proxy_cache` (`/var/cache/nginx/jep-media`, max 5 GB, 60 days unused, 30 days per file).
  - No basic auth on `/media/`: the files are public in Supabase anyway.
  - Range requests (video seeking) are served from the cache (`X-Cache: HIT`, 206). Each file is
    downloaded from Supabase once; this server's egress is effectively free.
- **App:** `playbackSrc(src)` (`app/utils/media.ts`) rewrites game-media URLs to
  `MEDIA_PROXY_PATH` (a new public env var, `/media` on production, empty in dev/tests).
  It's used where media elements get their address: pictures, the shared audio/video pool, the
  hidden pre-loaded pictures, and the buzzer opener's clip-length probe. Stored URLs (DB, JSON
  export) are unchanged.
- **Limits:**
  - SIGame packs up to **500 MB** (`MAX_SIQ_SIZE`); unzipped total 1.5 GB; single media files
    still ≤ 50 MB (Supabase).
  - nginx `client_max_body_size 510m`; app proxy timeouts 600 s (big imports upload media inside
    one request).
  - Memory: about 1–1.5 GB at peak per import, so one at a time is fine (the server has ~8 GB
    free).
- **Cleanup:** deleting a game from its own page now also deletes its media files that no other
  game uses (`deleteOwnGameWithMedia`); the admin's delete already did. Admin → Storage still
  finds and deletes any leftovers.

## Production setup (done)

- `/etc/nginx/sites-available/jep`: `proxy_cache_path` + `location /media/`; backup
  `jep.bak-20261218`.
- `/home/vlad/jep-prod/.env.local`: `MEDIA_PROXY_PATH="/media"` (baked into the build by the
  deploy).

## Tests

- `app/utils/playback-src.test.ts`.
- The checks above were run with curl against production: MISS then HIT, 206 from the cache.
