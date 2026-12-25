import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium, devices } from "playwright";
import demo from "../public/demo/clutter.json" with { type: "json" };

let workerProcess;
let browser;
let baseUrl;

before(async () => {
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const { port } = reservation.address();
  await new Promise((resolve) => reservation.close(resolve));
  baseUrl = `http://127.0.0.1:${port}`;
  const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
  workerProcess = spawn(process.execPath, [
    wrangler, "dev", "--local", "--ip", "127.0.0.1", "--port", String(port),
    "--inspector-port", "0", "--var", "MOCK_MODE:1",
  ], { env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });

  let log = "";
  for (const stream of [workerProcess.stdout, workerProcess.stderr]) {
    stream.on("data", (chunk) => { log = (log + chunk).slice(-4000); });
  }
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const ready = await fetch(baseUrl).then((response) => response.ok).catch(() => false);
    if (ready) {
      browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
      return;
    }
    if (workerProcess.exitCode !== null) break;
    await delay(250);
  }
  assert.fail(`Wranglerを起動できませんでした。\n${log}`);
});

after(async () => {
  await browser?.close();
  workerProcess?.kill();
});

async function openApp(t, configure) {
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    locale: "ja-JP",
    viewport: { width: 390, height: 844 },
  });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  await configure?.(page, context);
  await page.goto(baseUrl);
  await page.locator("#headword").waitFor();
  return { context, page };
}

async function search(page, word) {
  const input = page.locator("#word-input");
  await input.fill(word);
  await input.press("Enter");
}

test("明示的な検索操作でだけ通信し、検索結果とGoogleリンクを表示する", async (t) => {
  const requests = [];
  const { context, page } = await openApp(t, (page) => {
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/")) requests.push(url);
    });
  });
  const input = page.locator("#word-input");
  await input.fill("clutter");
  await page.getByRole("button", { name: "入力をクリア" }).click();
  assert.equal(await input.inputValue(), "");
  await search(page, "   ");
  await delay(350);
  assert.equal(requests.length, 0);

  await input.fill(" clutter ");
  const definition = page.waitForResponse((response) => response.url().includes("/api/definition?"));
  const images = page.waitForResponse((response) => response.url().includes("/api/images?"));
  await page.getByRole("button", { name: "検索", exact: true }).click();
  assert.ok((await definition).ok());
  assert.ok((await images).ok());
  await page.getByText("サンプル画像", { exact: true }).waitFor();
  assert.equal(await input.inputValue(), "clutter");
  assert.equal(await page.locator("#meanings li").count(), 2);
  assert.equal(await page.locator("#examples li").count(), 3);
  assert.equal(await page.locator("#collocations dt").count(), 3);
  assert.equal(await page.locator("#images li").count(), 6);
  assert.equal(requests.length, 2);
  assert.ok(requests.every((url) => url.searchParams.get("word") === "clutter"));

  await context.route("https://www.google.com/search?**", (route) => route.fulfill({ body: "Images" }));
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Google画像検索で開く" }).click();
  const popup = await popupPromise;
  const google = new URL(popup.url());
  assert.equal(google.hostname, "www.google.com");
  assert.equal(google.searchParams.get("tbm"), "isch");
  assert.equal(google.searchParams.get("q"), "clutter");
});

test("画像を先に表示し、辞書APIと個別サムネイルの失敗を局所化する", async (t) => {
  const dictionary = Promise.withResolvers();
  t.after(() => dictionary.resolve());
  const { page } = await openApp(t, async (page) => {
    await page.route("**/api/definition?**", async (route) => {
      await dictionary.promise;
      await route.fulfill({ status: 502, json: { error: "辞書APIに接続できませんでした。" } });
    });
    await page.route("https://thumb.example.test/**", (route) => route.fulfill({ status: 404 }));
    await page.route("**/api/images?**", (route) => route.fulfill({ json: {
      source: "brave",
      images: [{ title: "画像の題名", sourceUrl: "https://source.example.test/page", thumbnailUrl: "https://thumb.example.test/a.webp" }],
    } }));
  });

  await search(page, "clutter");
  await page.getByText("意味と例文を取得しています…").waitFor();
  await page.getByText("Brave Search", { exact: true }).waitFor();
  await page.locator(".image-link[data-unavailable=true]").waitFor();
  assert.equal(await page.locator("#images li").count(), 1);
  assert.equal(await page.locator("#images a").getAttribute("href"), "https://source.example.test/page");
  dictionary.resolve();
  await page.getByText("辞書APIに接続できませんでした。").waitFor();
  assert.ok(await page.locator("#images").isVisible());
  assert.ok(await page.locator("#google-images").isVisible());
});

test("画像APIが失敗しても辞書情報を表示し、APIの文字列をHTMLとして実行しない", async (t) => {
  const badMarkup = "<img src=x onerror=alert(1)>";
  const { page } = await openApp(t, async (page) => {
    await page.route("**/api/definition?**", (route) => route.fulfill({ json: {
      ...demo.definition,
      source: "openai",
      meanings: [{ ...demo.definition.meanings[0], translation: badMarkup }],
    } }));
    await page.route("**/api/images?**", (route) => route.fulfill({
      status: 502, json: { error: "画像検索APIから結果を取得できませんでした。" },
    }));
  });
  await search(page, "clutter");
  await page.getByText(badMarkup, { exact: true }).waitFor();
  await page.getByText("画像検索APIから結果を取得できませんでした。").waitFor();
  assert.equal(await page.locator("#meanings img").count(), 0);
  assert.equal(await page.locator("#examples li").count(), 3);
  assert.ok(await page.locator("#google-images").isVisible());
});

test("古い要求がAbortを無視しても、新しい結果を上書きしない", async (t) => {
  const oldSearch = Promise.withResolvers();
  t.after(() => oldSearch.resolve());
  const { page } = await openApp(t, async (page) => {
    await page.addInitScript(() => {
      const originalFetch = window.fetch;
      window.fetch = (url, options) => String(url).includes("word=clutter")
        ? originalFetch(url, { ...options, signal: undefined })
        : originalFetch(url, options);
    });
    await page.route("**/api/definition?**", async (route) => {
      const word = new URL(route.request().url()).searchParams.get("word");
      if (word === "clutter") await oldSearch.promise;
      await route.fulfill({ json: {
        ...demo.definition, word, source: "openai",
        meanings: [{ ...demo.definition.meanings[0], translation: word }],
      } });
    });
    await page.route("**/api/images?**", async (route) => {
      const word = new URL(route.request().url()).searchParams.get("word");
      if (word === "clutter") await oldSearch.promise;
      await route.fulfill({ json: { source: word === "clutter" ? "mock" : "brave", images: [] } });
    });
  });

  const initialRequest = page.waitForRequest((request) => request.url().includes("/api/definition?word=clutter"));
  await search(page, "clutter");
  await initialRequest;
  await search(page, "tidy shelf");
  await page.locator("#meanings").getByText("tidy shelf", { exact: true }).waitFor();
  const oldDefinition = page.waitForResponse((response) => response.url().includes("/api/definition?word=clutter"));
  const oldImages = page.waitForResponse((response) => response.url().includes("/api/images?word=clutter"));
  oldSearch.resolve();
  for (const response of await Promise.all([oldDefinition, oldImages])) await response.finished();

  assert.equal(await page.locator("#headword").textContent(), "tidy shelf");
  assert.equal(await page.locator("#meanings h3").textContent(), "tidy shelf");
  assert.equal(await page.locator("#images-source").textContent(), "Brave Search");
  assert.equal(new URL(await page.locator("#google-images").getAttribute("href")).searchParams.get("q"), "tidy shelf");
});

test("発音と例文の再生を切り替え、速度と端末の音声を引き継ぐ", async (t) => {
  const { page } = await openApp(t, (page) => page.addInitScript(() => {
    window.speechCalls = [];
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class { constructor(text) { this.text = text; } },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [
          { name: "Remote US", lang: "en-US", localService: false },
          { name: "Device US", lang: "en-US", localService: true },
          { name: "Device GB", lang: "en_GB", localService: true },
        ],
        cancel: () => window.speechCalls.push("cancel"),
        speak: (utterance) => window.speechCalls.push([
          utterance.text, utterance.lang, utterance.rate, utterance.voice?.name,
        ]),
      },
    });
  }));

  const us = page.getByRole("button", { name: "米国英語" });
  const gb = page.getByRole("button", { name: "英国英語" });
  await us.click();
  assert.equal(await us.getAttribute("aria-pressed"), "true");
  await page.getByRole("radio", { name: "0.75×" }).check();
  await gb.click();
  assert.equal(await us.getAttribute("aria-pressed"), "false");
  const example = page.getByRole("button", { name: "例文1を読み上げる" });
  await example.click();
  assert.equal(await gb.getAttribute("aria-pressed"), "false");
  assert.equal(await example.getAttribute("aria-pressed"), "true");
  assert.deepEqual(await page.evaluate(() => window.speechCalls), [
    ["clutter", "en-US", 1, "Device US"], "cancel",
    ["clutter", "en-GB", 0.75, "Device GB"], "cancel",
    [demo.definition.examples[0].english, "en-GB", 0.75, "Device GB"],
  ]);
});

test("iPhone相当の幅で2列・3行を保ち、タップ領域と横幅が収まる", async (t) => {
  const { page } = await openApp(t);
  for (const width of [320, 390, 430, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const layout = await page.evaluate(() => {
      const grid = document.querySelector(".image-grid");
      const rows = new Set([...grid.children].map((image) => image.getBoundingClientRect().top));
      const buttons = [...document.querySelectorAll(".audio-button")];
      return {
        width: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
        rows: rows.size,
        tapSize: Math.min(...buttons.flatMap((button) => {
          const rect = button.getBoundingClientRect();
          return [rect.width, rect.height];
        })),
        sticky: getComputedStyle(document.querySelector(".site-header")).position,
      };
    });
    assert.equal(layout.width, layout.viewportWidth);
    assert.equal(layout.columns, width < 640 ? 2 : 3);
    assert.equal(layout.rows, width < 640 ? 3 : 2);
    assert.ok(layout.tapSize >= 44);
    assert.equal(layout.sticky, "sticky");
  }
});

test("ManifestとService Workerを配信し、オフラインにはアプリ本体だけを残す", async (t) => {
  const { context, page } = await openApp(t);
  const response = await context.request.get(`${baseUrl}/manifest.webmanifest`);
  assert.match(response.headers()["content-type"], /application\/manifest\+json/);
  const manifest = await response.json();
  assert.equal(manifest.name, "Visual English");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ["192x192", "512x512"]);
  assert.ok((await context.request.get(`${baseUrl}/icons/apple-touch-icon.png`)).ok());

  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await search(page, "clutter");
  await page.getByText("サンプル画像", { exact: true }).waitFor();
  const cachedPaths = await page.evaluate(async () => {
    const keys = await caches.keys();
    return Promise.all(keys.map(async (key) => {
      const cache = await caches.open(key);
      return (await cache.keys()).map((request) => new URL(request.url).pathname);
    }));
  });
  assert.ok(cachedPaths.flat().includes("/"));
  assert.ok(cachedPaths.flat().includes("/app.js"));
  assert.ok(cachedPaths.flat().every((path) => !path.startsWith("/api/") && !path.startsWith("/demo/")));

  await context.setOffline(true);
  await page.reload();
  await page.getByRole("search").waitFor();
  await search(page, "clutter");
  await page.locator("#definition-status").getByText("オフラインです。", { exact: false }).waitFor();
});
