/**
 * Fetch wrapper for weak, slow or crowded networks.
 *
 * - Adds a timeout so a stuck request never freezes a screen (25 s for reads,
 *   60 s for writes so slow uploads on weak links can finish).
 * - Retries safe reads (GET and HEAD) on network failure, 429 and 5xx with a
 *   short exponential backoff (400 ms, 800 ms). Writes are never retried here
 *   so a payment or message is not sent twice; the offline outbox handles those.
 * - Respects a caller's AbortSignal.
 */
const READ_TIMEOUT_MS = 25_000;
const WRITE_TIMEOUT_MS = 60_000;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const resilientFetch: typeof fetch = async (input, init) => {
  const method = (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  const safe = SAFE_METHODS.has(method);
  const maxAttempts = safe ? 3 : 1;
  const timeoutMs = safe ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const external = init?.signal;
    const onExternalAbort = () => controller.abort(external?.reason);
    if (external) {
      if (external.aborted) controller.abort(external.reason);
      else external.addEventListener("abort", onExternalAbort, { once: true });
    }
    const timer = setTimeout(
      () => controller.abort(new DOMException("Request timed out", "TimeoutError")),
      timeoutMs,
    );

    try {
      const res = await fetch(input, { ...init, signal: controller.signal });
      const retryable = res.status === 429 || res.status >= 500;
      if (safe && retryable && attempt < maxAttempts - 1) {
        try {
          await res.body?.cancel();
        } catch {
          /* body already used or empty */
        }
        await sleep(400 * 2 ** attempt);
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (external?.aborted || attempt === maxAttempts - 1) throw err;
      await sleep(400 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
      external?.removeEventListener("abort", onExternalAbort);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Network request failed");
};

/** True when an error looks like a network drop, timeout or overloaded server. */
export function isTransientNetworkError(error: unknown): boolean {
  const text =
    error instanceof Error ? `${error.name} ${error.message}` : String(error ?? "");
  return /failed to fetch|networkerror|network request failed|load failed|timed? ?out|timeout|fetch failed|abort|50[0234]|429/i.test(
    text,
  );
}
