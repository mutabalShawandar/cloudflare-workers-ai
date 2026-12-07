# Cloudflare Workers AI for OhMyGame

Free AI image and speech generation for [OhMyGame](https://github.com/WhiteTowerAI/ohmygame),
the open-source AI game studio. Pictures are made with **FLUX.1 [schnell]**
and speech with **Deepgram Aura-2**, both on Cloudflare's servers, so it works
on any laptop, with no graphics card and no paid API key.

<!-- Screenshot: a canvas Image node with a generated sprite -->

## Why

Every other image or speech provider in OhMyGame needs either a paid API key
or a strong local GPU. A free Cloudflare account includes **10,000 neurons a
day** (reset at 00:00 UTC). A FLUX.1 [schnell] picture costs about 43 neurons,
roughly **200 free images a day**; Aura-2 speech costs about 2,727 neurons per
1,000 characters, roughly **3,600 free characters a day** of narration, voice
lines or dialogue.

## Install

1. In OhMyGame open **Plugins**, search the market for
   **Cloudflare Workers AI** and add it.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/ai/workers-ai)
   open **Workers AI → Use REST API**:
   - **Create a Workers AI API Token** (Workers AI Read and Edit), and
   - copy your **Account ID** (32 letters and digits).
3. Enter both on the plugin's page or in **Settings → Providers**.
4. On the canvas, add an **Image** node, choose **FLUX.1 [schnell]**, or an
   **Audio** node, choose **Aura-2 (English)** and a voice, and generate. The
   agent can use either too.

When the daily allowance is used up, generation says so until the reset. On a
Workers Paid plan Cloudflare bills the excess instead.

## How it works

- [`media/adapter.js`](media/adapter.js) runs in OhMyGame's plugin sandbox. It
  can reach only `api.cloudflare.com`, and the app adds your token to its
  requests; the script never sees it.
- The account ID is part of Cloudflare's URL, so it is a plugin setting pinned
  to each generation.
- Each generation is one recorded request: retrying after a lost answer reads
  the saved result instead of running the model again and spending quota.
- FLUX.1 [schnell] takes only a prompt, so the canvas hides size and
  aspect-ratio controls.
- Aura-2 (English) speaks the prompt word for word in one of its 40 voices,
  Luna by default.

## Develop

```sh
npm install
npm run check          # validates the package as OhMyGame does when adding it
OHMYGAME_APP=../ohmygame npm test   # runs the adapter in the app's real sandbox
```

`npm test` needs a checkout of [OhMyGame](https://github.com/WhiteTowerAI/ohmygame)
(branch `dev`) with its dependencies installed. To try local changes, add this
folder in OhMyGame under **Plugins › Add plugin › This computer** with
**Develop** on.

## Release

Raise `version` in `package.json` and `.ohmygame-plugin/plugin.json`, then
push the tag `v<version>`. The release workflow packs the plugin and attaches
it to the GitHub release; OhMyGame's market picks it up within a few hours.

## License

Apache-2.0. Not affiliated with Cloudflare or OhMyGame.
