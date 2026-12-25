import { ApiError, fetchProviderJson } from "./http.ts";
import { isRecord } from "./types.ts";
import type { SearchImage } from "./types.ts";

function webUrl(value: unknown, httpsOnly = false): string | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (url.username || url.password) return;
    if (url.protocol === "https:" || (!httpsOnly && url.protocol === "http:")) return url.href;
  } catch {
    // URL を持たない検索結果は飛ばし、残りを表示する。
  }
}

export async function getImages(word: string, apiKey: string): Promise<SearchImage[]> {
  const url = new URL("https://api.search.brave.com/res/v1/images/search");
  url.search = new URLSearchParams({
    q: word,
    count: "6",
    safesearch: "strict",
    spellcheck: "false",
  }).toString();

  const response = await fetchProviderJson(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
  }, "画像検索API", 10000);

  if (!isRecord(response) || !Array.isArray(response.results)) {
    throw new ApiError(502, "画像検索の応答を読み取れませんでした。");
  }

  const images: SearchImage[] = [];
  for (const item of response.results.slice(0, 6)) {
    if (!isRecord(item) || !isRecord(item.thumbnail)) continue;
    const sourceUrl = webUrl(item.url);
    const thumbnailUrl = webUrl(item.thumbnail.src, true);
    if (sourceUrl && thumbnailUrl) {
      images.push({
        title: typeof item.title === "string" && item.title.trim() ? item.title.trim() : new URL(sourceUrl).hostname,
        thumbnailUrl,
        sourceUrl,
      });
    }
  }
  return images;
}
