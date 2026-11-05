import { describe, expect, it, vi } from "vitest";
import { HttpError, fetchWithRetry, retryAfterMs } from "../src/retry";

const resp = (status: number, headers: Record<string, string> = {}) =>
  new Response(status === 200 ? '{"ok":true}' : "err", { status, headers });

describe("fetchWithRetry", () => {
  it("retries 429s with backoff then succeeds", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(resp(429))
      .mockResolvedValueOnce(resp(503))
      .mockResolvedValueOnce(resp(200));
    const sleeps: number[] = [];
    const res = await fetchWithRetry("u", {}, { fetchImpl, sleep: async (ms) => void sleeps.push(ms), baseDelayMs: 100 });
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[0]).toBeGreaterThanOrEqual(50);
    expect(sleeps[0]).toBeLessThanOrEqual(100);
    expect(sleeps[1]).toBeGreaterThanOrEqual(100);
    expect(sleeps[1]).toBeLessThanOrEqual(200);
  });

  it("honors Retry-After (capped)", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(resp(429, { "retry-after": "3" })).mockResolvedValueOnce(resp(200));
    const sleeps: number[] = [];
    await fetchWithRetry("u", {}, { fetchImpl, sleep: async (ms) => void sleeps.push(ms), maxDelayMs: 2000 });
    expect(sleeps).toEqual([2000]);
  });

  it("gives up after N retries with the last HttpError", async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => resp(429));
    await expect(fetchWithRetry("u", {}, { fetchImpl, retries: 2, sleep: async () => {} })).rejects.toBeInstanceOf(HttpError);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("does not retry 400s", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(resp(400));
    await expect(fetchWithRetry("u", {}, { fetchImpl, sleep: async () => {} })).rejects.toMatchObject({ status: 400 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries network errors", async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce(resp(200));
    const res = await fetchWithRetry("u", {}, { fetchImpl, sleep: async () => {} });
    expect(res.ok).toBe(true);
  });

  it("parses Retry-After dates", () => {
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(retryAfterMs(null)).toBeUndefined();
  });
});
