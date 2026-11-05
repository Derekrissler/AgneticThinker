export interface RetryOptions {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public body: string,
  ) {
    super(`HTTP ${status}: ${body.slice(0, 300)}`);
    this.name = "HttpError";
  }
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function isRetryable(status: number): boolean {
  return status === 429 || status === 408 || (status >= 500 && status <= 599);
}

/** Parse Retry-After (seconds or HTTP date) into ms, or undefined. */
export function retryAfterMs(header: string | null, now = Date.now()): number | undefined {
  if (!header) return undefined;
  const secs = Number(header);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(header);
  if (!Number.isNaN(date)) return Math.max(0, date - now);
  return undefined;
}

/**
 * fetch with retry + exponential backoff (equal jitter) on 429 / 5xx / network errors.
 * Honors Retry-After when present (capped at maxDelayMs).
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  opts: RetryOptions = {},
): Promise<Response> {
  const retries = opts.retries ?? 4;
  const base = opts.baseDelayMs ?? 500;
  const max = opts.maxDelayMs ?? 8000;
  const sleep = opts.sleep ?? defaultSleep;
  const doFetch = opts.fetchImpl ?? fetch;

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res: Response | undefined;
    try {
      res = await doFetch(url, init);
    } catch (err) {
      lastErr = err;
    }
    if (res) {
      if (res.ok) return res;
      const body = await res.text();
      lastErr = new HttpError(res.status, body);
      if (!isRetryable(res.status)) throw lastErr;
    }
    if (attempt === retries) break;
    const backoff = Math.min(max, base * 2 ** attempt);
    const hinted = res ? retryAfterMs(res.headers.get("retry-after")) : undefined;
    const delay = hinted !== undefined ? Math.min(max, hinted) : backoff / 2 + Math.random() * (backoff / 2);
    await sleep(delay);
  }
  throw lastErr;
}
