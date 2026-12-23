import assert from "node:assert/strict";
import { it } from "node:test";
import entries from "../entries.mjs";

const imageEntry = entries.find((entry) => entry.name === "image");
const speakEntry = entries.find((entry) => entry.name === "speak");

const RUN_IMAGE = "https://api.cloudflare.com/client/v4/accounts/{{secret:accountId}}/ai/run/@cf/black-forest-labs/flux-1-schnell";
const RUN_SPEECH = "https://api.cloudflare.com/client/v4/accounts/{{secret:accountId}}/ai/run/@cf/deepgram/aura-2-en";

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const MP3 = Buffer.concat(
  Array.from({ length: 10 }, () => {
    const frame = Buffer.alloc(192);
    frame.set([0xff, 0xfb, 0x54, 0xc0]);
    return frame;
  }),
);

const okImage = () =>
  Response.json({ result: { image: Buffer.from(JPEG).toString("base64") }, success: true, errors: [], messages: [] });
const okSpeech = () => new Response(new Uint8Array(MP3), { headers: { "content-type": "audio/mpeg" } });
const failed = (status, code, message) =>
  Response.json({ result: null, success: false, errors: [{ code, message }], messages: [] }, { status });

function makeHost(reply) {
  const requests = [];
  const saved = [];
  const progress = [];
  return {
    requests,
    saved,
    progress,
    host: {
      signal: new AbortController().signal,
      project: "/fake/project",
      data: "/fake/data",
      progress(message) {
        progress.push(message);
      },
      async save(file, bytes) {
        saved.push({ file, bytes: Buffer.from(bytes) });
        return `/fake/project/.ohmygame/media/plugins/cloudflare-workers-ai/${file}`;
      },
      async fetch(url, init = {}) {
        const request = {
          url: String(url),
          method: init.method ?? "GET",
          headers: new Headers(init.headers),
          body: typeof init.body === "string" ? JSON.parse(init.body) : init.body,
        };
        requests.push(request);
        const answer = await reply?.(request);
        if (answer) return answer;
        if (request.url === RUN_IMAGE) return okImage();
        if (request.url === RUN_SPEECH) return okSpeech();
        throw new Error(`Unexpected request: ${request.url}`);
      },
    },
  };
}

it("exports image (provides: image) and speak entries with expected schemas", () => {
  assert.ok(imageEntry, "missing image entry");
  assert.ok(speakEntry, "missing speak entry");
  assert.equal(imageEntry.provides, "image");
  assert.equal(imageEntry.risk, "paid");
  assert.equal(imageEntry.scope, "project");
  assert.deepEqual(imageEntry.positional, ["prompt"]);
  assert.equal(imageEntry.input.properties.aspectRatio, undefined);
  assert.equal(imageEntry.input.properties.resolution, undefined);
  assert.equal(imageEntry.input.properties.steps.default, 4);

  assert.equal(speakEntry.provides, undefined);
  assert.equal(speakEntry.risk, "paid");
  assert.equal(speakEntry.scope, "project");
  assert.deepEqual(speakEntry.positional, ["text"]);
  assert.equal(speakEntry.input.properties.voice.enum.length, 40);
  assert.equal(speakEntry.input.properties.voice.default, "luna");
});

it("generates a FLUX.1 [schnell] image using secret placeholders and saves JPEG bytes", async () => {
  const { host, requests, saved } = makeHost();
  const result = await imageEntry.run({ prompt: "  pixel art fox  " }, host);

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, RUN_IMAGE);
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].headers.get("authorization"), "Bearer {{secret:apiToken}}");
  assert.deepEqual(requests[0].body, { prompt: "pixel art fox", steps: 4 });

  assert.equal(saved.length, 1);
  assert.match(saved[0].file, /^flux-1-schnell-\d+\.jpg$/);
  assert.deepEqual(saved[0].bytes, Buffer.from(JPEG));
  assert.deepEqual(result.data, { model: "@cf/black-forest-labs/flux-1-schnell", steps: 4 });
  assert.equal(result.files, undefined);
});

it("passes custom steps to FLUX.1 [schnell]", async () => {
  const { host, requests } = makeHost();
  await imageEntry.run({ prompt: "tavern icon", steps: 7 }, host);
  assert.deepEqual(requests[0].body, { prompt: "tavern icon", steps: 7 });
});

it("explains 429 daily allowance limit, 401/403 permissions, and 5xx errors for images", async () => {
  let response = failed(429, 3036, "Account limited");
  const { host } = makeHost(() => response);

  await assert.rejects(imageEntry.run({ prompt: "fox" }, host), /Account limited.*00:00 UTC/);

  response = failed(403, 10000, "Authentication error");
  await assert.rejects(imageEntry.run({ prompt: "fox" }, host), /Workers AI Read and Edit.*accountId/);

  response = failed(401, 10000, "Invalid token");
  await assert.rejects(imageEntry.run({ prompt: "fox" }, host), /Workers AI Read and Edit/);

  response = failed(502, 10000, "Bad gateway");
  await assert.rejects(imageEntry.run({ prompt: "fox" }, host), /Cloudflare 502: Bad gateway/);

  response = Response.json({ result: {}, success: true, errors: [], messages: [] });
  await assert.rejects(imageEntry.run({ prompt: "fox" }, host), /returned no picture/);
});

it("speaks English text with Deepgram Aura-2 in Luna by default and saves MP3", async () => {
  const { host, requests, saved } = makeHost();
  const result = await speakEntry.run({ text: "  Hello there  " }, host);

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, RUN_SPEECH);
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].headers.get("authorization"), "Bearer {{secret:apiToken}}");
  assert.deepEqual(requests[0].body, { text: "Hello there", speaker: "luna", encoding: "mp3" });

  assert.equal(saved.length, 1);
  assert.match(saved[0].file, /^aura-2-luna-\d+\.mp3$/);
  assert.deepEqual(saved[0].bytes, MP3);
  assert.deepEqual(result.data, { model: "@cf/deepgram/aura-2-en", voice: "luna" });
  assert.equal(result.files, undefined);
});

it("speaks in the requested Aura-2 voice", async () => {
  const { host, requests, saved } = makeHost();
  await speakEntry.run({ text: "fast forward", voice: "zeus" }, host);
  assert.deepEqual(requests[0].body, { text: "fast forward", speaker: "zeus", encoding: "mp3" });
  assert.match(saved[0].file, /^aura-2-zeus-\d+\.mp3$/);
});

it("explains 429, 403, 404 account errors, and 500 errors for speech", async () => {
  let response = failed(429, 3036, "Account limited");
  const { host } = makeHost(() => response);

  await assert.rejects(speakEntry.run({ text: "fox" }, host), /Account limited.*00:00 UTC/);

  response = failed(401, 10000, "Unauthorized");
  await assert.rejects(speakEntry.run({ text: "fox" }, host), /Workers AI Read and Edit/);

  response = failed(404, 7003, "Could not route to account");
  await assert.rejects(speakEntry.run({ text: "fox" }, host), /accountId/);

  response = failed(500, 10000, "Internal error");
  await assert.rejects(speakEntry.run({ text: "fox" }, host), /Cloudflare 500: Internal error/);
});

it("rejects a blank prompt or text without sending a request", async () => {
  const { host, requests } = makeHost();
  await assert.rejects(imageEntry.run({ prompt: "   " }, host), /Describe the picture/);
  await assert.rejects(speakEntry.run({ text: " \n " }, host), /words to read aloud/);
  assert.equal(requests.length, 0);
});

it("suggests checking accountId only for account and routing errors", async () => {
  let response = failed(400, 5006, "Invalid input: prompt must be a string");
  const { host } = makeHost(() => response);
  await assert.rejects(imageEntry.run({ prompt: "fox" }, host), (error) => {
    assert.match(error.message, /Cloudflare 400: Invalid input/);
    assert.doesNotMatch(error.message, /accountId/);
    return true;
  });

  response = failed(404, 7003, "Could not route to /accounts/abc/ai/run, perhaps your object identifier is invalid?");
  await assert.rejects(imageEntry.run({ prompt: "fox" }, host), /accountId/);
});
