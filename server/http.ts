/** fetch that gives up after `ms`, so a stalled platform cannot hold a request until the host kills it. */
export function timedFetch(url: string | URL, init: RequestInit = {}, ms = 25000): Promise<Response> {
  return fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(ms) });
}
