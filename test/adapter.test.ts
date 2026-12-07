import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { it, type TestContext } from "node:test";
import type { PluginServices as Services } from "../app/src/daemon/plugin-services.js";
import type { PluginMediaProviders as Media } from "../app/src/daemon/plugin-media-providers.js";

const app = path.resolve(process.env.OHMYGAME_APP ?? "app");
const load = (name: string) =>
  import(pathToFileURL(path.join(app, `src/daemon/${name}.ts`)).href);
const plugin = fileURLToPath(new URL("..", import.meta.url));
const ID = "mutabalshawandar/cloudflare-workers-ai";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const RUN = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/@cf/black-forest-labs/flux-1-schnell`;
const RUN_SPEECH = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/@cf/deepgram/aura-2-en`;
const sharp = createRequire(path.join(app, "package.json"))("sharp") as (
  input: Buffer | { create: object },
) => { jpeg(): { toBuffer(): Promise<Buffer> } };
const JPEG = await sharp({
  create: { width: 1024, height: 1024, channels: 3, background: "#f6821f" },
})
  .jpeg()
  .toBuffer();
// A tenth of a second of MPEG-1/64 kbps/48 kHz silence, demuxable as MP3.
const MP3 = Buffer.concat(
  Array.from({ length: 10 }, () => {
    const frame = Buffer.alloc(192);
    frame.set([0xff, 0xfb, 0x54, 0xc0]);
    return frame;
  }),
);
const ok = () =>
  Response.json({ result: { image: JPEG.toString("base64") }, success: true, errors: [], messages: [] });
const okSpeech = () => new Response(new Uint8Array(MP3), { headers: { "content-type": "audio/mpeg" } });
const failed = (status: number, code: number, message: string) =>
  Response.json({ result: null, success: false, errors: [{ code, message }], messages: [] }, { status });

type Request = { url: string; method: string; body?: any; headers: Headers };
async function setup(
  t: TestContext,
  reply?: (request: Request) => Response | Promise<Response> | undefined,
  config: Record<string, string> = { apiToken: "test-cf-token", accountId: ACCOUNT },
) {
  const [{ PluginServices }, { PluginMediaProviders }, { mediaTaskJournal }] = await Promise.all([
    load("plugin-services"),
    load("plugin-media-providers"),
    load("media-task-journal"),
  ]);
  const root = await mkdtemp(path.join(tmpdir(), "ohmygame-cloudflare-"));
  const requests: Request[] = [];
  const fetcher: typeof fetch = async (url, init) => {
    const request = {
      url: String(url),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      ...(typeof init?.body === "string" ? { body: JSON.parse(init.body) } : {}),
    };
    requests.push(request);
    const answer = await reply?.(request);
    if (answer) return answer;
    if (request.url === RUN) return ok();
    if (request.url === RUN_SPEECH) return okSpeech();
    throw new Error("Unexpected request: " + request.url);
  };
  const services: Services = new PluginServices({ directory: path.join(root, "store") });
  await services.installManaged(plugin, { consent: false });
  await services.setEveryProject(ID, true);
  const media: Media = new PluginMediaProviders(services, fetcher);
  await services.configure(ID, config);
  t.after(async () => {
    await media.close();
    await services.close();
    await rm(root, { recursive: true, force: true });
  });
  const providers = await media.imageProviders();
  const audioProviders = await media.audioProviders();
  return {
    media,
    providers,
    requests,
    services,
    model: providers[0]?.models[0]!,
    voiceProvider: audioProviders[0]!,
    voice: audioProviders[0]?.models[0]!,
    journal: (id = "job-1") => mediaTaskJournal(path.join(root, "tasks"), id),
  };
}

it("lists FLUX schnell without size controls and generates through the real host sandbox", async (t) => {
  const s = await setup(t);
  assert.deepEqual(s.providers[0]!.models.map((m) => m.id), ["@cf/black-forest-labs/flux-1-schnell"]);
  assert.equal(s.model.supportsResolution, false);
  assert.equal(s.model.supportsAspectRatio, false);
  const result = await s.media.generateImage(
    s.model,
    { prompt: "  pixel art fox  ", resolution: "4K", aspectRatio: "21:9" },
    undefined,
    { journal: await s.journal() },
  );
  assert.deepEqual(result.bytes, JPEG);
  assert.equal(s.requests.length, 1);
  const [sent] = s.requests;
  assert.equal(sent!.url, RUN);
  assert.equal(sent!.method, "POST");
  assert.equal(sent!.headers.get("authorization"), "Bearer test-cf-token");
  // The schema accepts only prompt and steps; size choices are not sent.
  assert.deepEqual(sent!.body, { prompt: "pixel art fox", steps: 4 });
});

it("reuses the recorded answer instead of running the model again", async (t) => {
  let lose = true;
  const s = await setup(t, (r) => {
    if (r.url === RUN && lose) {
      lose = false;
      return failed(502, 10000, "Bad gateway");
    }
  });
  await assert.rejects(
    s.media.generateImage(s.model, { prompt: "fox" }, undefined, { journal: await s.journal() }),
    /Cloudflare 502/,
  );
  await assert.rejects(
    s.media.generateImage(s.model, { prompt: "fox" }, undefined, { journal: await s.journal() }),
    /Cloudflare 502/,
  );
  assert.equal(s.requests.length, 1);
  // A new generation is a new request.
  assert.deepEqual(
    (await s.media.generateImage(s.model, { prompt: "fox" }, undefined, { journal: await s.journal("job-2") })).bytes,
    JPEG,
  );
  assert.equal(s.requests.length, 2);
});

it("explains an exhausted daily allowance and a refused token", async (t) => {
  let status = 429;
  const s = await setup(t, (r) =>
    r.url === RUN ? failed(status, status === 429 ? 3036 : 10000, status === 429 ? "Account limited" : "Authentication error") : undefined,
  );
  await assert.rejects(
    s.media.generateImage(s.model, { prompt: "fox" }, undefined, { journal: await s.journal() }),
    /Account limited.*00:00 UTC/,
  );
  status = 403;
  await assert.rejects(
    s.media.generateImage(s.model, { prompt: "fox" }, undefined, { journal: await s.journal("job-2") }),
    /Workers AI Read and Edit/,
  );
});

it("rejects a malformed account ID before any request", async (t) => {
  const s = await setup(t, undefined, { apiToken: "test-cf-token", accountId: "my-account" });
  await assert.rejects(
    s.media.generateImage(s.model, { prompt: "fox" }, undefined, { journal: await s.journal() }),
    /account ID/,
  );
  assert.equal(s.requests.length, 0);
});

it("treats a success without a picture as uncertain", async (t) => {
  const s = await setup(t, (r) =>
    r.url === RUN ? Response.json({ result: {}, success: true, errors: [], messages: [] }) : undefined,
  );
  for (let attempt = 0; attempt < 2; attempt++)
    await assert.rejects(
      s.media.generateImage(s.model, { prompt: "fox" }, undefined, { journal: await s.journal() }),
      /no picture/,
    );
  assert.equal(s.requests.length, 1);
});

it("lists Aura-2's 40 voices and speaks text in Luna by default", async (t) => {
  const s = await setup(t);
  assert.equal(s.voice.capabilities.readsText, true);
  assert.equal(s.voiceProvider.voices.length, 40);
  assert.equal(s.voiceProvider.voices[0]!.id, "luna");
  const result = await s.media.generateAudio(s.voice, { prompt: "  Hello there  " }, undefined, await s.journal());
  assert.deepEqual(result.bytes, MP3);
  assert.equal(s.requests.length, 1);
  const [sent] = s.requests;
  assert.equal(sent!.url, RUN_SPEECH);
  assert.equal(sent!.headers.get("authorization"), "Bearer test-cf-token");
  assert.deepEqual(sent!.body, { text: "Hello there", speaker: "luna", encoding: "mp3" });
});

it("speaks in the voice asked for", async (t) => {
  const s = await setup(t);
  await s.media.generateAudio(s.voice, { prompt: "fast forward", voiceId: "zeus" }, undefined, await s.journal());
  assert.equal(JSON.parse(JSON.stringify(s.requests[0]!.body)).speaker, "zeus");
});

it("reuses the recorded speech instead of paying for it again", async (t) => {
  let lose = true;
  const s = await setup(t, (r) => {
    if (r.url === RUN_SPEECH && lose) {
      lose = false;
      return failed(502, 10000, "Bad gateway");
    }
  });
  await assert.rejects(
    s.media.generateAudio(s.voice, { prompt: "fox" }, undefined, await s.journal()),
    /Cloudflare 502/,
  );
  await assert.rejects(
    s.media.generateAudio(s.voice, { prompt: "fox" }, undefined, await s.journal()),
    /Cloudflare 502/,
  );
  assert.equal(s.requests.length, 1);
  // A new generation is a new request.
  assert.deepEqual(
    (await s.media.generateAudio(s.voice, { prompt: "fox" }, undefined, await s.journal("job-2"))).bytes,
    MP3,
  );
  assert.equal(s.requests.length, 2);
});

it("explains an exhausted daily allowance for speech too", async (t) => {
  const s = await setup(t, (r) =>
    r.url === RUN_SPEECH ? failed(429, 3036, "Account limited") : undefined,
  );
  await assert.rejects(
    s.media.generateAudio(s.voice, { prompt: "fox" }, undefined, await s.journal()),
    /Account limited.*00:00 UTC/,
  );
});

it("rejects a malformed account ID before any speech request", async (t) => {
  const s = await setup(t, undefined, { apiToken: "test-cf-token", accountId: "my-account" });
  await assert.rejects(
    s.media.generateAudio(s.voice, { prompt: "fox" }, undefined, await s.journal()),
    /account ID/,
  );
  assert.equal(s.requests.length, 0);
});
