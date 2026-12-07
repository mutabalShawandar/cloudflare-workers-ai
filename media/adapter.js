// Cloudflare Workers AI text-to-image and text-to-speech for OhMyGame
// (developers.cloudflare.com/workers-ai/models/flux-1-schnell,
// /workers-ai/models/aura-2-en and /get-started/rest-api).
// Runs in OhMyGame's sandbox: host.fetch/host.submit reach only api.cloudflare.com, and
// `auth: true` adds the API token, which this script never sees. The account ID is
// part of the URL, so it comes from the pinned settings in input.configuration.

const API = "https://api.cloudflare.com/client/v4/accounts";
// FLUX.1 [schnell] takes only a prompt (1–2,048 characters) and 1–8 steps (4 by default).
const MODELS = { "@cf/black-forest-labs/flux-1-schnell": { maxPrompt: 2048, steps: 4 } };
// Aura-2 (English) speaks a prompt word for word; no documented character limit.
const SPEECH_MODELS = new Set(["@cf/deepgram/aura-2-en"]);

/** The Cloudflare account ID pinned to the generation, or an error for a malformed one. */
function readAccountId(input) {
  const accountId = String(input.configuration?.accountId ?? "").trim();
  // Account IDs are 32 hexadecimal characters (dashboard → Workers AI → Use REST API).
  if (!/^[0-9a-f]{32}$/i.test(accountId))
    return { error: "Enter your Cloudflare account ID (32 letters and digits) in the plugin's settings" };
  return { accountId };
}

/** Cloudflare's API envelope, and the first error message in it. */
async function read(response) {
  const text = await response.text();
  let answer;
  try { answer = JSON.parse(text); } catch { answer = undefined; }
  const first = answer && Array.isArray(answer.errors) ? answer.errors[0] : undefined;
  const message = (first && typeof first.message === "string" && first.message) || text.slice(0, 300) || `Cloudflare answered ${response.status}`;
  return { answer, message: message.slice(0, 600) };
}

/** The error this status means, shared by every model, or undefined to keep reading the answer. */
async function failureFor(response) {
  if (response.status === 429) {
    const { message } = await read(response);
    return { error: `Cloudflare's limit was reached (${message}). The free daily allowance resets at 00:00 UTC.` };
  }
  if (response.status === 401 || response.status === 403) {
    const { message } = await read(response);
    return { error: `Cloudflare refused the token (${message}). It needs Workers AI Read and Edit permission for this account.` };
  }
  if (!response.ok) {
    const { message } = await read(response);
    return { error: `Cloudflare ${response.status}: ${message}` };
  }
  return undefined;
}

export default {
  image: {
    async start(input, host) {
      const model = MODELS[input.model];
      if (!model) return { error: `${input.model} isn't offered here` };
      const account = readAccountId(input);
      if (account.error) return account;
      const prompt = input.prompt.trim();
      if (!prompt) return { error: "Describe the picture to make" };
      if (prompt.length > model.maxPrompt) return { error: `Keep the prompt under ${model.maxPrompt} characters for this model` };

      // One paid step: a lost answer is never sent again by Retry.
      const response = await host.submit("generate", `${API}/${account.accountId}/ai/run/${input.model}`, {
        method: "POST", auth: true, json: { prompt, steps: model.steps },
      });
      // A server error may come after Cloudflare ran the model: throwing keeps the
      // request marked as possibly sent, so a retry doesn't spend the quota again.
      if (response.status >= 500) { const { message } = await read(response); throw new Error(`Cloudflare ${response.status}: ${message}`); }
      const failure = await failureFor(response);
      if (failure) return failure;
      const { answer } = await read(response);
      const image = answer && answer.result && answer.result.image;
      if (typeof image !== "string" || !image)
        throw new Error("Cloudflare returned no picture. Retry reads the same answer without running the model again.");
      return { outputs: [{ base64: image, mediaType: "image/jpeg" }] };
    },
  },
  audio: {
    async start(input, host) {
      if (!SPEECH_MODELS.has(input.model)) return { error: `${input.model} isn't offered here` };
      const account = readAccountId(input);
      if (account.error) return account;
      const text = input.prompt.trim();
      if (!text) return { error: "Enter the words to read aloud" };

      // One paid step, saved as a file: Retry reads it back instead of paying again.
      const response = await host.submit("speech", `${API}/${account.accountId}/ai/run/${input.model}`, {
        method: "POST", auth: true, responseType: "file",
        json: { text, speaker: input.voiceId || "luna", encoding: "mp3" },
      });
      if (response.status >= 500) { const { message } = await read(response); throw new Error(`Cloudflare ${response.status}: ${message}`); }
      const failure = await failureFor(response);
      if (failure) return failure;
      return { outputs: [await response.file()] };
    },
  },
};
