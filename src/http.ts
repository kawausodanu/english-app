export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function fetchProviderJson(
  url: string | URL,
  options: RequestInit,
  provider: string,
  timeoutMs: number,
): Promise<unknown> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal, redirect: "error" });
    if (response.status === 429) {
      throw new ApiError(429, `${provider}の利用上限に達しました。時間をおいてお試しください。`);
    }
    if (!response.ok) {
      // 外部サービスのエラー本文やリクエストヘッダーはクライアントへ渡さない。
      throw new ApiError(502, `${provider}から結果を取得できませんでした。`);
    }
    return await response.json();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (signal.aborted) {
      throw new ApiError(504, `${provider}からの応答が時間内に届きませんでした。`);
    }
    throw new ApiError(502, `${provider}から結果を取得できませんでした。`);
  }
}
