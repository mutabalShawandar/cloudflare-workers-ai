# Changelog

## 1.0.0-beta.1 — 2026-12-28

- Migrated to OhMyGame v3 (`omg-plugin.json` and zero-dependency `entries.mjs`).
- Image generation (`FLUX.1 [schnell]`) provides `image` for `omg gen image`, `omg models image`, and the Asset Canvas, with optional `steps` (1–8, default 4).
- Speech synthesis (`Deepgram Aura-2`, 40 voices, `luna` default) is now exposed as `omg cloudflare-workers-ai speak <text> [--voice <name>]`.
- Both `apiToken` and `accountId` are configured directly in Settings › Providers or `omg plugin config cloudflare-workers-ai`, with OhMyGame injecting `{{secret:accountId}}` into the request path and redacting it from logs.
- Blank prompts and speech text are refused before anything is sent to Cloudflare, and the `accountId` hint now shows only for account and routing errors.

## 0.2.0 — 2026-12-07

- Added speech generation with Deepgram Aura-2 (English), 40 voices, Luna by
  default. Add an **Audio** node on the canvas or use the agent's audio tools.
  About 2,727 neurons per 1,000 characters; free up to the daily allowance.

## 0.1.0 — 2026-12-03

- Initial release: image generation with FLUX.1 [schnell] on Cloudflare
  Workers AI. About 43 neurons a picture; free up to the daily allowance.
