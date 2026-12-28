/** How long a page waits for an answer that places, pays or sends something: the sign-in token and the answer together. */
export const ANSWER_LIMIT_MS = 15_000;
/** For a read that has something to fall back on. */
export const READ_LIMIT_MS = 5_000;

/**
 * Runs `work` and gives up after `ms`, also when the work ignores the signal:
 * a token refresh can hang for 30 seconds. Rejects at the limit. Not
 * AbortSignal.timeout: old Safari lacks it, and a test clock can't move it.
 */
export async function withTimeLimit<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(stop.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('No answer in time'));
          stop.abort();
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** `body` is undefined when the answer is not JSON. Rejects when there is no whole answer. */
export async function fetchJson(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; body: any }> {
  const res = await fetch(url, init);
  const body = await res.json().catch((e: unknown) => {
    if (e instanceof SyntaxError) return undefined;
    throw e;
  });
  return { ok: res.ok, status: res.status, body };
}
