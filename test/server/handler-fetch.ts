// A `fetch` that calls a collections handler in memory (no network), for component tests in happy-dom.
import { Readable } from 'node:stream';
import type { CollectionsHandler } from '../../src/server/index';

export function handlerFetch(handler: CollectionsHandler): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const body = typeof init.body === 'string' ? [Buffer.from(init.body)] : [];
    const req = Object.assign(Readable.from(body), {
      method: init.method ?? 'GET',
      url: url.pathname + url.search,
      headers: Object.fromEntries(
        Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]),
      ),
    });
    return new Promise<Response>(resolve => {
      const headers: Record<string, string> = {};
      const res = {
        statusCode: 200,
        headersSent: false,
        setHeader(name: string, value: string) {
          headers[name] = value;
        },
        end(text?: string) {
          resolve(new Response(text ?? null, { status: res.statusCode, headers }));
        },
      };
      handler(req as any, res as any);
    });
  }) as typeof fetch;
}
