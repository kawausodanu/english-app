import demo from "../public/demo/clutter.json" with { type: "json" };
import { isAccessAuthorized } from "./access.ts";
import { getImages } from "./brave.ts";
import { ApiError } from "./http.ts";
import { getDefinition } from "./openai.ts";
import type { Env } from "./types.ts";

function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", "no-store");
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  return Response.json(data, { status, headers: responseHeaders });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
    const mock = env.MOCK_MODE === "1";
    const local = env.LOCAL_DEV === "1" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

    // Static Assetsを含む全パスで検証する。開発用のモックは外部APIを呼ばない。
    if (!mock && !local && !(await isAccessAuthorized(request, env))) {
      const error = "Cloudflare Accessでの認証が必要です。";
      return isApi
        ? json({ error }, 403)
        : new Response(error, { status: 403, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });
    }
    if (!isApi) return env.ASSETS.fetch(request);

    const definition = url.pathname === "/api/definition";
    if (!definition && url.pathname !== "/api/images") {
      return json({ error: "APIが見つかりませんでした。" }, 404);
    }
    if (request.method !== "GET") {
      return json({ error: "GETメソッドでリクエストしてください。" }, 405, { Allow: "GET" });
    }
    const word = url.searchParams.get("word")?.trim() ?? "";
    if (!word || word.length > 80 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(word)) {
      return json({ error: "英単語や表現を80文字以内で入力してください。" }, 400);
    }

    try {
      if (mock) {
        if (word.toLowerCase() !== demo.definition.word) {
          return json({ error: "モックでは clutter を検索できます。" }, 404);
        }
        return definition
          ? json({ ...demo.definition, word, source: "mock" })
          : json({ images: demo.images, source: "mock" });
      }
      if (definition) {
        const key = env.OPENAI_API_KEY?.trim();
        if (!key) throw new ApiError(503, "辞書APIキーが未設定です。");
        const entry = await getDefinition(word, key, env.OPENAI_MODEL?.trim() || undefined);
        return json({ ...entry, source: "openai" });
      }
      const key = env.BRAVE_SEARCH_API_KEY?.trim();
      if (!key) throw new ApiError(503, "画像検索APIキーが未設定です。");
      return json({ images: await getImages(word, key), source: "brave" });
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status);
      return json({ error: "検索処理で問題が発生しました。" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
