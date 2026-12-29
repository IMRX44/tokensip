import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTokenSipServer, type TokenSipServer } from "../src/index.js";

describe("gateway presets", () => {
  let ts: TokenSipServer;
  let key: string;

  beforeAll(async () => {
    ts = await createTokenSipServer({
      config: { dataDir: ":memory:", logLevel: "silent", dashboard: false },
      env: { OPENAI_API_KEY: "mock-openai", CHEAPER_INFERENCE_API_KEY: "mock-ci", FREEAI_API_KEY: "mock-freeai" },
    });
    key = ts.app.keys.create({ name: "test" }).key;
  });

  afterAll(async () => {
    await ts?.close();
  });

  it.each([
    ["cheaper-inference", "chat/completions", "gpt-5.4", "https://api.cheaperinference.com/v1", "Bearer mock-ci"],
    ["cheaper-inference", "messages", "claude-sonnet-4.6", "https://api.cheaperinference.com/v1", "mock-ci"],
    ["freeai", "chat/completions", "auto/coding:free", "https://www.freeai.com/api/v1", "Bearer mock-freeai"],
  ])("routes /%s/v1/%s with its own credentials", async (id, path, model, base, expected) => {
    const upstream = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({}));
    try {
      const response = await ts.fastify.inject({
        method: "POST",
        url: `/${id}/v1/${path}`,
        headers: { authorization: `Bearer ${key}` },
        payload: { model, messages: [], max_tokens: 1 },
      });
      expect(response.statusCode).toBe(200);
      expect(response.headers["x-tokensip-provider"]).toBe(id);
      expect(upstream).toHaveBeenCalledTimes(1);
      const [url, init] = upstream.mock.calls[0]!;
      expect(url).toBe(`${base}/${path}`);
      const headers = new Headers(init?.headers);
      expect(headers.get("authorization")).toBe(path === "messages" ? null : expected);
      expect(headers.get("x-api-key")).toBe(path === "messages" ? expected : null);
    } finally {
      upstream.mockRestore();
    }
  });

  it("keeps shared model IDs on their existing route and rejects unsupported surfaces", () => {
    const route = { surface: "openai", model: "gpt-5.4", passthrough: false } as const;
    expect(ts.app.resolve(route).preset.id).toBe("openai");
    expect(() => ts.app.resolve({ ...route, presetId: "freeai", surface: "anthropic" })).toThrow();
  });
});
