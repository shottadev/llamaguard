# web-v2 — Vercel Design System UI

Polished frontend for LlamaGuard.SOL using the Geist design system.

## Launch

```bash
# From examples/llamaguard/
npm run web-v2

# Or manually:
npx --yes serve web-v2 -l 3000 --cors
```

The proxy must be running separately:

```bash
npm run proxy
```

Then open http://localhost:3000.

## What Changed

The v2 frontend is a **presentation-only** refinement:

- **No backend changes.** API, consensus, settlement, providers, and architecture are unchanged.
- **No API changes.** The same `/api/check` endpoint and JSON contract.
- **Same component structure.** Provider cards, consensus verdict, tally bar, settlement — all present.
- **Original preserved.** `web/` remains available as rollback (`npm run web`).

## Design System

Based on Vercel's Geist design language:

- **Surface:** Near-white canvas (`#fafafa`) with white elevated cards, 1px hairline borders
- **Typography:** Inter (Geist Sans substitute) + JetBrains Mono (Geist Mono substitute)
- **Depth:** Minimal — 1px hairlines + whisper shadows, never heavy elevation
- **Color:** Near-black ink (`#171717`) for headings, blue accent for safe, red for unsafe
- **Shapes:** 12px card radius, 100px pill CTAs, 6px square nav buttons

## Coexistence

Both frontends work with the same proxy:

| Version | Command | URL |
|---------|---------|-----|
| Original (dark theme) | `npm run web` | http://localhost:3000 |
| V2 (Geist design) | `npm run web-v2` | http://localhost:3000 |

Run one at a time (same port), or serve on different ports:

```bash
npx --yes serve web -l 3000 --cors &
npx --yes serve web-v2 -l 3001 --cors &
```
