import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createCollectionsHandler } from '../../src/server/index';

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

describe('createCollectionsHandler', () => {
  it('refuses to start without authorize', () => {
    expect(() => createCollectionsHandler({} as any)).toThrow(/authorize/);
    expect(() => createCollectionsHandler(undefined as any)).toThrow(/authorize/);
  });

  it('works as a plain node:http handler', async () => {
    const handler = createCollectionsHandler({ authorize: () => true });
    server = createServer((req, res) => handler(req, res));
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/workspaces`);
    expect(res.status).toBe(501);
    expect(res.headers.get('content-type')).toBe('application/json');
  });
});
