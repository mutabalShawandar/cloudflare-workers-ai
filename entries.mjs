// Cloudflare Workers AI text-to-image and text-to-speech for OhMyGame v3
// (developers.cloudflare.com/workers-ai/models/flux-1-schnell,
// /workers-ai/models/aura-2-en and /get-started/rest-api).
// OhMyGame injects {{secret:apiToken}} into the Authorization header and
// {{secret:accountId}} into the URL path exclusively for api.cloudflare.com;
// this module never sees the raw secret values.

const API = "https://api.cloudflare.com/client/v4/accounts/{{secret:accountId}}/ai/run";
const KEY = { authorization: "Bearer {{secret:apiToken}}" };

// FLUX.1 [schnell] takes a prompt (1–2,048 characters) and 1–8 diffusion steps (4 by default).
const IMAGE_MODELS = {
  "@cf/black-forest-labs/flux-1-schnell": {
    title: "FLUX.1 [schnell]",
    description: "Fast FLUX model. Square pictures from a text prompt; about 43 neurons each.",
  },
};
const DEFAULT_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

// Deepgram Aura-2 (English) speaks text word for word in 40 voices, Luna by default.
const DEFAULT_SPEECH_MODEL = "@cf/deepgram/aura-2-en";
const DEFAULT_VOICE = "luna";
const VOICES = [
  "luna", "amalthea", "andromeda", "apollo", "arcas", "aries", "asteria", "athena",
  "atlas", "aurora", "callista", "cora", "cordelia", "delia", "draco", "electra",
  "harmonia", "helena", "hera", "hermes", "hyperion", "iris", "janus", "juno",
  "jupiter", "mars", "minerva", "neptune", "odysseus", "ophelia", "orion", "orpheus",
  "pandora", "phoebe", "pluto", "saturn", "thalia", "theia", "vesta", "zeus",
];

/** Parse Cloudflare's API envelope and extract the first error message if present. */
async function readEnvelope(response) {
  const text = await response.text();
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    answer = undefined;
  }
  const first = Array.isArray(answer?.errors) ? answer.errors[0] : undefined;
  const message =
    (typeof first?.message === "string" && first.message) ||
    text.slice(0, 300) ||
    `Cloudflare answered ${response.status}`;
  return { answer, message: message.slice(0, 600) };
}

/** Throw a clear error when Cloudflare returns a non-OK status. */
async function assertOk(response) {
  if (response.ok) return;
  const { message } = await readEnvelope(response);
  if (response.status === 429) {
    throw new Error(`Cloudflare's limit was reached (${message}). The free daily allowance resets at 00:00 UTC.`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      `Cloudflare refused the token (${message}). It needs Workers AI Read and Edit permission for this account; check apiToken and accountId with \`omg plugin config cloudflare-workers-ai\`.`,
    );
  }
  // A wrong account ID breaks the URL: "Could not route to /accounts/…, perhaps your object identifier is invalid?"
  if ((response.status === 400 || response.status === 404) && /account|could not route|no route|object identifier/i.test(message)) {
    throw new Error(
      `Cloudflare ${response.status}: ${message} (verify your 32-character accountId with \`omg plugin config cloudflare-workers-ai accountId <value>\`).`,
    );
  }
  throw new Error(`Cloudflare ${response.status}: ${message}`);
}

export default [
  {
    name: "image",
    summary: "Make a square picture with FLUX.1 [schnell] on Cloudflare Workers AI",
    description:
      "Fast FLUX model on Cloudflare's servers (~43 neurons per picture; free accounts get 10,000 neurons/day, reset at 00:00 UTC). Takes only a text prompt and optional diffusion steps (1–8, default 4).",
    risk: "paid",
    scope: "project",
    provides: "image",
    positional: ["prompt"],
    input: {
      type: "object",
      properties: {
        prompt: { type: "string", minLength: 1, maxLength: 2048, description: "What to draw (1–2,048 characters)" },
        model: {
          anyOf: Object.entries(IMAGE_MODELS).map(([id, spec]) => ({
            const: id,
            title: spec.title,
            description: spec.description,
          })),
          default: DEFAULT_IMAGE_MODEL,
        },
        steps: { type: "integer", minimum: 1, maximum: 8, default: 4, description: "Number of diffusion steps (1–8, default 4)" },
      },
      required: ["prompt"],
    },
    examples: [
      { input: { prompt: "Pixel art fox sprite on a clean background" }, about: "Generate a square picture with FLUX.1 [schnell] at default 4 steps" },
      { input: { prompt: "Isometric medieval tavern icon", steps: 6 }, about: "Generate a square picture with 6 diffusion steps" },
    ],
    async run(input, host) {
      const modelId = input.model ?? DEFAULT_IMAGE_MODEL;
      const spec = IMAGE_MODELS[modelId];
      const prompt = input.prompt.trim();
      if (!prompt) throw new Error("Describe the picture to make.");
      const steps = input.steps ?? 4;

      host.progress(`Generating with ${spec.title}`);
      const response = await host.fetch(`${API}/${modelId}`, {
        method: "POST",
        headers: { ...KEY, "content-type": "application/json" },
        body: JSON.stringify({ prompt, steps }),
        signal: host.signal,
      });

      await assertOk(response);
      const { answer, message } = await readEnvelope(response);
      if (answer?.success === false) throw new Error(`Cloudflare: ${message}`);

      const encoded = answer?.result?.image;
      if (typeof encoded !== "string" || !encoded) throw new Error("Cloudflare returned no picture.");

      const bytes = Buffer.from(encoded.replace(/^data:[^,]*,/, ""), "base64");
      if (!bytes.length) throw new Error("Cloudflare returned an empty picture.");

      await host.save(`flux-1-schnell-${Date.now()}.jpg`, bytes);
      return { text: `Made it with ${spec.title}:`, data: { model: modelId, steps } };
    },
  },
  {
    name: "speak",
    summary: "Read English text aloud with Deepgram Aura-2 on Cloudflare Workers AI, as an MP3 in the project",
    description:
      "Deepgram Aura-2 (English) on Cloudflare's servers with 40 voices, Luna by default (~2,727 neurons per 1,000 characters; free accounts get 10,000 neurons/day, reset at 00:00 UTC).",
    risk: "paid",
    scope: "project",
    positional: ["text"],
    input: {
      type: "object",
      properties: {
        text: { type: "string", minLength: 1, description: "English words to read aloud" },
        model: { enum: [DEFAULT_SPEECH_MODEL], default: DEFAULT_SPEECH_MODEL, description: "Deepgram Aura-2 (English) voice model" },
        voice: { enum: VOICES, default: DEFAULT_VOICE, description: "Aura-2 speaker voice (40 voices, luna by default)" },
      },
      required: ["text"],
    },
    examples: [
      { input: { text: "Welcome to the tavern, traveler." }, about: "Speak English text in the default Luna voice" },
      { input: { text: "Hold the gate! The siege begins!", voice: "zeus" }, about: "Speak English text in the Zeus voice" },
    ],
    async run(input, host) {
      const modelId = input.model ?? DEFAULT_SPEECH_MODEL;
      const text = input.text.trim();
      if (!text) throw new Error("Enter the words to read aloud.");
      const voice = input.voice ?? DEFAULT_VOICE;

      host.progress(`Speaking with Aura-2 (${voice})`);
      const response = await host.fetch(`${API}/${modelId}`, {
        method: "POST",
        headers: { ...KEY, "content-type": "application/json" },
        body: JSON.stringify({ text, speaker: voice, encoding: "mp3" }),
        signal: host.signal,
      });

      await assertOk(response);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length) throw new Error("Cloudflare returned no audio.");

      await host.save(`aura-2-${voice}-${Date.now()}.mp3`, bytes);
      return { text: `Spoken by ${voice} (Aura-2):`, data: { model: modelId, voice } };
    },
  },
];
