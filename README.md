# Cloudflare Workers AI for OhMyGame

Free AI image and speech generation for [OhMyGame](https://github.com/WhiteTowerAI/ohmygame) (v3),
the open-source AI game studio. Pictures are made with **FLUX.1 [schnell]**
and speech with **Deepgram Aura-2**, both on Cloudflare's servers, so it works
on any laptop, with no graphics card and no paid API key.

## Why

Every other image or speech provider in OhMyGame needs either a paid API key
or a strong local GPU. A free Cloudflare account includes **10,000 neurons a
day** (reset at 00:00 UTC). A FLUX.1 [schnell] picture costs about 43 neurons,
roughly **200 free images a day**; Aura-2 speech costs about 2,727 neurons per
1,000 characters, roughly **3,600 free characters a day** of narration, voice
lines or dialogue.

## Install & Configure

1. Install from **Plugins › Discover** (search **Cloudflare Workers AI**) or the CLI:
   ```sh
   omg plugin add mutabalShawandar/cloudflare-workers-ai --yes
   ```
2. In the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/ai/workers-ai)
   open **Workers AI → Use REST API**:
   - **Create a Workers AI API Token** (Workers AI Read and Edit), and
   - copy your **Account ID** (32 letters and digits).
3. Enter both in **Settings › Providers**, the plugin's Settings drawer, or via the CLI:
   ```sh
   omg plugin config cloudflare-workers-ai apiToken <your-api-token>
   omg plugin config cloudflare-workers-ai accountId <your-32-char-account-id>
   ```

When the daily allowance is used up, generation says so until the reset at 00:00 UTC.
On a Workers Paid plan Cloudflare bills the excess instead.

## Usage

### Image generation (FLUX.1 [schnell])

Choose **FLUX.1 [schnell]** on a canvas **Image** node, in **Project Settings › Models**, or via `omg gen image`:

```sh
# List available image models
omg models image

# Generate a square image (default 4 diffusion steps)
omg gen image "pixel art fox sprite" --model cloudflare-workers-ai/@cf/black-forest-labs/flux-1-schnell

# Override diffusion steps (1–8)
omg gen image "isometric medieval tavern icon" \
  --model cloudflare-workers-ai/@cf/black-forest-labs/flux-1-schnell \
  --options '{"steps": 6}'
```

### Text-to-speech (Deepgram Aura-2)

Speak English dialogue or narration into the project as an MP3 (40 voices, `luna` by default):

```sh
omg cloudflare-workers-ai speak "Welcome to the tavern, traveler."
omg cloudflare-workers-ai speak "Hold the gate! The siege begins!" --voice zeus
```

Agents in OhMyGame can also invoke both image generation (`gen_image`) and speech (`cloudflare_workers_ai_speak`).

## How it works

- [`entries.mjs`](entries.mjs) runs in OhMyGame v3's isolated plugin process with zero third-party dependencies.
- Both `apiToken` and `accountId` are stored in OhMyGame's secret store and substituted by the engine only on requests to `api.cloudflare.com` (`Authorization: Bearer {{secret:apiToken}}` and `/accounts/{{secret:accountId}}/ai/run/...`); plugin code never sees the raw values and OhMyGame redacts them from logs and responses.
- FLUX.1 [schnell] takes only a prompt and optional `steps` (1–8), so the canvas hides size and aspect-ratio controls.
- Aura-2 (English) speaks text word for word in one of its 40 voices, `luna` by default.

## Develop & Test

```sh
# Run unit tests (Node built-in test runner, no npm install required)
node --test

# Validate omg-plugin.json, entries, and schema examples
omg plugin check .

# Link this folder with live reload during development
omg plugin dev . --yes
```

## Release

Raise `version` in `omg-plugin.json`, then publish either with `omg plugin publish .` (requires `omg github login`) or by pushing tag `v<version>` so [`.github/workflows/release.yml`](.github/workflows/release.yml) builds and attaches `cloudflare-workers-ai-<version>.tar.gz` to the GitHub release. OhMyGame's v3 plugin index picks up new releases within 30 minutes.

## License

Apache-2.0. Not affiliated with Cloudflare or OhMyGame.
