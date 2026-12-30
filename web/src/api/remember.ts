/**
 * Answers this tab already has. A screen that opens again shows them at once and asks for new ones
 * in the background. They live in memory only: a reload, a business switch or a sign out drops them.
 * Every request that can change data drops them too, so nothing here outlives a save.
 *
 * Off until `watchWrites()` runs (main.tsx). Before that nothing is kept, and tests see plain calls.
 */

/** A remembered answer older than this is not shown at all. */
export const KEEP_MS = 30 * 60_000;
const MAX_ENTRIES = 100;

let watching = false;
let writes = 0;
const answers = new Map<string, { data: unknown; at: number }>();
const running = new Map<string, Promise<unknown>>();

/** Forget everything. Runs after every write and when access is refused. */
export function forgetAll(): void {
  writes += 1;
  answers.clear();
  running.clear();
}

/** Counts writes. An answer asked for before a write and received after it may be old. */
export const writeCount = (): number => writes;

export function recall<T>(key: string, maxAge = KEEP_MS): T | null {
  const hit = answers.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > maxAge) return null;
  // A copy, so a screen that edits its rows changes nothing for the next one.
  return structuredClone(hit.data) as T;
}

export function remember(key: string, data: unknown): void {
  if (!watching) return;
  answers.delete(key);
  answers.set(key, { data: structuredClone(data), at: Date.now() });
  if (answers.size > MAX_ENTRIES) answers.delete(answers.keys().next().value!);
}

/** Two parts of a screen that ask for the same thing at the same time share one request. */
export async function shareRequest<T>(key: string, ask: () => Promise<T>): Promise<T> {
  if (!watching) return ask();
  let now = running.get(key) as Promise<T> | undefined;
  if (!now) {
    now = ask().finally(() => {
      if (running.get(key) === now) running.delete(key);
    });
    running.set(key, now);
  }
  return structuredClone(await now);
}

/**
 * Watches every request the app sends, whichever helper sends it. A request that is not a read
 * forgets everything when it ends, also when it fails: it may still have landed.
 */
export function watchWrites(target: { fetch: typeof fetch } = window): void {
  if (watching) return;
  watching = true;
  const send = target.fetch.bind(target);
  target.fetch = async (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const reads = method === 'GET' || method === 'HEAD';
    try {
      const res = await send(input, init);
      if (res.status === 401 || res.status === 403) forgetAll();
      return res;
    } finally {
      if (!reads) forgetAll();
    }
  };
}

/** For tests: back to the start. */
export function stopWatching(): void {
  watching = false;
  forgetAll();
}
