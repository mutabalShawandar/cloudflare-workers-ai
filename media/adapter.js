// Cloudflare Workers AI text-to-image for OhMyGame
// (developers.cloudflare.com/workers-ai/models/flux-1-schnell and /get-started/rest-api).
// Runs in OhMyGame's sandbox: host.submit reaches only api.cloudflare.com, and
// `auth: true` adds the API token, which this script never sees. The account ID is
// part of the URL, so it comes from the pinned settings in input.configuration.

const API = "https://api.cloudflare.com/client/v4/accounts";
// FLUX.1 [schnell] takes only a prompt (1–2,048 characters) and 1–8 steps (4 by default).
const MODELS = { "@cf/black-forest-labs/flux-1-schnell": { maxPrompt: 2048, steps: 4 } };

/** Cloudflare's API envelope, and the first error message in it. */
async function read(response) {
  const text = await response.text();
  let answer;
  try { answer = JSON.parse(text); } catch { answer = undefined; }
  const first = answer && Array.isArray(answer.errors) ? answer.errors[0] : undefined;
  const message = (first && typeof first.message === "string" && first.message) || text.slice(0, 300) || `Cloudflare answered ${response.status}`;
  return { answer, message: message.slice(0, 600) };
}

export default {
  image: {
    async start(input, host) {
      const model = MODELS[input.model];
      if (!model) return { error: `${input.model} isn't offered here` };
      const accountId = String(input.configuration?.accountId ?? "").trim();
      // Account IDs are 32 hexadecimal characters (dashboard → Workers AI → Use REST API).
      if (!/^[0-9a-f]{32}$/i.test(accountId))
        return { error: "Enter your Cloudflare account ID (32 letters and digits) in the plugin's settings" };
      const prompt = input.prompt.trim();
      if (!prompt) return { error: "Describe the picture to make" };
      if (prompt.length > model.maxPrompt) return { error: `Keep the prompt under ${model.maxPrompt} characters for this model` };

      // One paid step: a lost answer is never sent again by Retry.
      const response = await host.submit("generate", `${API}/${accountId}/ai/run/${input.model}`, {
        method: "POST", auth: true, json: { prompt, steps: model.steps },
      });
      const { answer, message } = await read(response);
      // A server error may come after Cloudflare ran the model: throwing keeps the
      // request marked as possibly sent, so a retry doesn't spend the quota again.
      if (response.status >= 500) throw new Error(`Cloudflare ${response.status}: ${message}`);
      if (response.status === 429)
        return { error: `Cloudflare's limit was reached (${message}). The free daily allowance resets at 00:00 UTC.` };
      if (response.status === 401 || response.status === 403)
        return { error: `Cloudflare refused the token (${message}). It needs Workers AI Read and Edit permission for this account.` };
      if (!response.ok) return { error: `Cloudflare ${response.status}: ${message}` };
      const image = answer && answer.result && answer.result.image;
      if (typeof image !== "string" || !image)
        throw new Error("Cloudflare returned no picture. Retry reads the same answer without running the model again.");
      return { outputs: [{ base64: image, mediaType: "image/jpeg" }] };
    },
  },
};
