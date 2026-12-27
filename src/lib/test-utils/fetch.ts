import { withGlobals } from './globals';

export type FetchHandler = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Response | Promise<Response>;

export const jsonResponse = (
  body: unknown,
  init: ResponseInit = {},
): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    ...init,
    headers: { 'content-type': 'application/json', ...init.headers },
  });

/** Runs `fn` with a stubbed global `fetch`, restoring the original in `finally`. */
export function withFetch<T>(handler: FetchHandler, fn: () => T): T {
  return withGlobals({ fetch: handler }, fn);
}
