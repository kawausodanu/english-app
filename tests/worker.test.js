import assert from "node:assert/strict";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import demo from "../public/demo/clutter.json" with { type: "json" };
import worker from "../src/worker.ts";

const localEnv = {
  LOCAL_DEV: "1",
  OPENAI_API_KEY: "test-openai",
  BRAVE_SEARCH_API_KEY: "test-brave",
};

function request(path, env = localEnv, options, origin = "http://127.0.0.1") {
  return worker.fetch(new Request(new URL(path, origin), options), env);
}

function openAiResponse(definition = { ...demo.definition, found: true }) {
  return Response.json({
    status: "completed",
    output: [
      { type: "reasoning" },
      { type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(definition) }] },
    ],
  });
}

test("モックは外部APIを呼ばず、clutterの定義と画像を返す", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("upstream fetch"));
  const env = { ...localEnv, MOCK_MODE: "1" };
  const [definition, images] = await Promise.all([
    request("/api/definition?word=%20clutter%20", env),
    request("/api/images?word=CLUTTER", env),
  ]);

  assert.equal(definition.status, 200);
  assert.equal(definition.headers.get("cache-control"), "no-store");
  assert.deepEqual(await definition.json(), { ...demo.definition, source: "mock" });
  assert.deepEqual(await images.json(), { images: demo.images, source: "mock" });
  assert.equal((await request("/api/definition?word=tidy", env)).status, 404);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("空欄、長すぎる入力、未対応ルートとメソッドは外部APIを呼ばない", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("upstream fetch"));
  assert.equal((await request("/api/definition?word=%20%20")).status, 400);
  assert.equal((await request(`/api/images?word=${"a".repeat(81)}`)).status, 400);
  assert.equal((await request("/api/images?word=foo%0Abar")).status, 400);
  assert.equal((await request("/api/unknown")).status, 404);
  const response = await request("/api/images?word=clutter", localEnv, { method: "POST" });
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET");
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("無認証の本番アクセスと未設定のキーを拒否する", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => assert.fail("upstream fetch"));
  const origin = "https://example.workers.dev";
  const unprotectedEnv = { ...localEnv, ASSETS: { fetch: () => assert.fail("asset fetch") } };
  for (const path of ["/", "/style.css", "/api/definition?word=clutter", "/api/images?word=clutter"]) {
    const response = await request(path, unprotectedEnv, undefined, origin);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("cache-control"), "no-store");
  }
  assert.equal((await request("/api/definition?word=clutter", { LOCAL_DEV: "1" })).status, 503);
  assert.equal((await request("/api/images?word=clutter", { LOCAL_DEV: "1" })).status, 503);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("Accessの署名、発行元、対象、有効期限を検証してから静的ファイルを返す", async (t) => {
  const { privateKey, publicKey } = await generateKeyPair("RS256", { extractable: true });
  const issuer = "https://visual-english-test.cloudflareaccess.com";
  const audience = "visual-english-test-audience";
  const jwk = { ...await exportJWK(publicKey), kid: "test-key", alg: "RS256", use: "sig" };
  const fetchMock = t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(String(url), `${issuer}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  });
  const env = {
    CF_ACCESS_TEAM_DOMAIN: issuer,
    CF_ACCESS_AUDIENCE: audience,
    ASSETS: { fetch: () => new Response("protected content") },
  };
  const token = (aud = audience, expiry = "5m", iss = issuer) => new SignJWT({})
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(iss)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(expiry)
    .sign(privateKey);
  const withToken = (value) => ({ headers: { "Cf-Access-Jwt-Assertion": value } });

  const valid = await token();
  assert.equal(await (await request("/", env, withToken(valid))).text(), "protected content");
  assert.equal((await request("/api/definition?word=clutter", env, withToken(valid))).status, 503);
  const otherKey = await generateKeyPair("RS256");
  const wrongSignature = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime("5m").sign(otherKey.privateKey);
  for (const invalid of [await token("other"), await token(audience, "0s"), await token(audience, "5m", "https://other.example"), wrongSignature]) {
    assert.equal((await request("/", env, withToken(invalid))).status, 403);
  }
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("Responses APIの厳格なスキーマ出力を使用し、モデル設定を反映する", async (t) => {
  const provider = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(options.headers.Authorization, "Bearer test-openai");
    const body = JSON.parse(options.body);
    assert.equal(body.model, "test-model");
    assert.equal(body.store, false);
    assert.equal(body.text.format.type, "json_schema");
    assert.equal(body.text.format.strict, true);
    assert.equal(body.text.format.schema.properties.examples.maxItems, 3);
    assert.deepEqual(JSON.parse(body.input), { word: "clutter" });
    return openAiResponse();
  });
  const response = await request("/api/definition?word=%20clutter%20", { ...localEnv, OPENAI_MODEL: "test-model" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ...demo.definition, source: "openai" });
  assert.equal(provider.mock.callCount(), 1);
});

test("不完全な辞書応答と不明な語、プロバイダーのエラーを処理する", async (t) => {
  const replies = [
    openAiResponse({ ...demo.definition, found: true, examples: [] }),
    Response.json({ status: "incomplete", output: [] }),
    Response.json({ status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "refusal" }] }] }),
    openAiResponse({ word: "clutter", found: false, meanings: [], examples: [], collocations: [] }),
    new Response("provider detail", { status: 429 }),
    new Response("not json", { status: 200 }),
    new Response("provider detail", { status: 401 }),
  ];
  t.mock.method(globalThis, "fetch", () => replies.shift());
  for (const status of [502, 502, 422, 404, 429, 502, 502]) {
    const response = await request("/api/definition?word=clutter");
    assert.equal(response.status, status);
    assert.doesNotMatch((await response.json()).error, /provider detail|test-openai/);
  }
});

test("Braveには補正なしの検索語を送り、上位6件の安全な参照先だけを返す", async (t) => {
  const provider = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.origin + url.pathname, "https://api.search.brave.com/res/v1/images/search");
    assert.equal(url.searchParams.get("q"), "clear the clutter");
    assert.equal(url.searchParams.get("count"), "6");
    assert.equal(url.searchParams.get("safesearch"), "strict");
    assert.equal(url.searchParams.get("spellcheck"), "false");
    assert.equal(options.headers["X-Subscription-Token"], "test-brave");
    const results = Array.from({ length: 8 }, (_, index) => ({
      title: `Image ${index}`,
      thumbnail: { src: `https://thumb.example/${index}.webp` },
      url: index === 2 ? "javascript:alert(1)" : `https://source.example/${index}`,
      properties: { url: `https://original.example/${index}.webp` },
    }));
    return Response.json({ results });
  });

  const response = await request("/api/images?word=%20clear%20the%20clutter%20");
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.source, "brave");
  assert.deepEqual(body.images.map((image) => image.title), ["Image 0", "Image 1", "Image 3", "Image 4", "Image 5"]);
  assert.equal(body.images[0].sourceUrl, "https://source.example/0");
  assert.equal(body.images[0].thumbnailUrl, "https://thumb.example/0.webp");
  assert.equal(provider.mock.callCount(), 1);
});

test("画像が0件の場合と画像APIの応答が壊れている場合を区別する", async (t) => {
  const replies = [Response.json({ results: [] }), Response.json({ error: "wrong format" })];
  t.mock.method(globalThis, "fetch", () => replies.shift());
  assert.deepEqual(await (await request("/api/images?word=clutter")).json(), { source: "brave", images: [] });
  assert.equal((await request("/api/images?word=clutter")).status, 502);
});
