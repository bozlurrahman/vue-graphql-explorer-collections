import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createCollectionsHandler,
  createStore,
  type CollectionNode,
  type CollectionStore,
} from '../../src/server/index';

let server: Server | undefined;
let store: CollectionStore;
let base: string;
let wid: string;

const json = { 'content-type': 'application/json' };

async function start(options: Partial<Parameters<typeof createCollectionsHandler>[0]> = {}, mount = '') {
  const handler = createCollectionsHandler({ store, authorize: () => true, ...options });
  server = createServer((req, res) => handler(req, res));
  await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}${mount}`;
}

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = json) {
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
}

beforeEach(async () => {
  store = await createStore('sqlite::memory:');
  wid = (await store.listWorkspaces())[0]!.id;
});

afterEach(async () => {
  server?.close();
  server = undefined;
  await store.close();
});

describe('createCollectionsHandler', () => {
  it('refuses to start without authorize or store', () => {
    expect(() => createCollectionsHandler({ store } as any)).toThrow(/authorize/);
    expect(() => createCollectionsHandler(undefined as any)).toThrow(/authorize/);
    expect(() => createCollectionsHandler({ authorize: () => true } as any)).toThrow(/store/);
  });

  it('creates, lists, updates and removes nodes', async () => {
    await start();
    const ws = await call('GET', '/workspaces');
    expect(ws.status).toBe(200);
    expect(ws.headers.get('cache-control')).toBe('no-store');
    expect(ws.body).toEqual([{ id: wid, name: 'Team collections' }]);

    const c = await call('POST', '/nodes', { workspaceId: wid, parentId: null, kind: 'collection', name: ' C ' });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ name: 'C', version: 1 });
    const r = await call('POST', '/nodes', {
      workspaceId: wid,
      parentId: c.body.id,
      kind: 'request',
      name: 'R',
      request: { query: '{ a }', headers: '{"Authorization": "Bearer abc", "Auth-Token": "{{token}}", "x-a": "1"}' },
    });
    expect(r.status).toBe(201);
    // Literal credential removed by the server too; a placeholder-only one stays.
    expect(JSON.parse(r.body.request.headers)).toEqual({ 'Auth-Token': '{{token}}', 'x-a': '1' });
    expect(r.body.request).toMatchObject({ variables: '', operationName: null, description: '' });

    const list = await call('GET', `/nodes?workspaceId=${wid}`);
    expect(list.body.map((n: { name: string }) => n.name)).toEqual(['C', 'R']);

    const u = await call('PATCH', `/nodes/${r.body.id}`, { version: 1, name: 'R2' });
    expect(u.body).toMatchObject({ name: 'R2', version: 2 });
    const stale = await call('PATCH', `/nodes/${r.body.id}`, { version: 1, name: 'R3' });
    expect(stale.status).toBe(409);
    expect(stale.body.current).toMatchObject({ name: 'R2', version: 2 });

    expect((await call('DELETE', `/nodes/${c.body.id}?version=2`)).status).toBe(409);
    expect((await call('DELETE', `/nodes/${c.body.id}?version=1`)).status).toBe(204);
    expect((await call('GET', `/nodes?workspaceId=${wid}`)).body).toEqual([]);
    const gone = await call('PATCH', `/nodes/${r.body.id}`, { version: 2, name: 'x' });
    expect(gone).toMatchObject({ status: 409, body: { current: null } });
  });

  it('keeps the tree valid', async () => {
    await start();
    const add = (body: object) => call('POST', '/nodes', { workspaceId: wid, ...body });
    const c = (await add({ parentId: null, kind: 'collection', name: 'C' })).body;
    const f = (await add({ parentId: c.id, kind: 'folder', name: 'F' })).body;
    const g = (await add({ parentId: f.id, kind: 'folder', name: 'G' })).body;
    const r = (await add({ parentId: c.id, kind: 'request', name: 'R' })).body;
    expect((await add({ parentId: c.id, kind: 'collection', name: 'x' })).status).toBe(400);
    expect((await add({ parentId: null, kind: 'folder', name: 'x' })).status).toBe(400);
    expect((await add({ parentId: r.id, kind: 'folder', name: 'x' })).status).toBe(400);
    expect((await add({ parentId: 'missing', kind: 'folder', name: 'x' })).status).toBe(409);
    expect((await add({ parentId: null, kind: 'thing', name: 'x' })).status).toBe(400);
    expect((await add({ parentId: null, kind: 'collection', name: '  ' })).status).toBe(400);
    expect((await add({ parentId: null, kind: 'collection', name: 'x'.repeat(201) })).status).toBe(400);
    // Not into itself or below itself.
    expect((await call('PATCH', `/nodes/${f.id}`, { version: 1, parentId: g.id })).status).toBe(400);
    expect((await call('PATCH', `/nodes/${f.id}`, { version: 1, parentId: f.id })).status).toBe(400);
    expect((await call('PATCH', `/nodes/${c.id}`, { version: 1, parentId: f.id })).status).toBe(400);
    expect((await call('PATCH', `/nodes/${f.id}`, { version: 1, request: { query: '' } })).status).toBe(400);
    expect((await call('PATCH', `/nodes/${g.id}`, { version: 1, parentId: c.id })).status).toBe(200);
    // Another workspace's parent does not exist here.
    const other = (await call('POST', '/workspaces', { name: 'Other' })).body;
    const oc = (await call('POST', '/nodes', { workspaceId: other.id, parentId: null, kind: 'collection', name: 'O' }))
      .body;
    expect((await call('PATCH', `/nodes/${r.id}`, { version: 1, parentId: oc.id })).status).toBe(409);
    expect((await call('GET', '/nodes?workspaceId=missing')).status).toBe(404);
  });

  it('blanks secret environment values and checks names', async () => {
    await start();
    const e = await call('POST', '/environments', {
      workspaceId: wid,
      name: 'Dev',
      variables: [
        { key: 'url', value: 'http://x', secret: false },
        { key: 'token', value: 'abc', secret: true },
      ],
    });
    expect(e.status).toBe(201);
    expect(e.body.variables).toEqual([
      { key: 'url', value: 'http://x', secret: false },
      { key: 'token', value: '', secret: true },
    ]);
    const bad = (variables: unknown) => call('POST', '/environments', { workspaceId: wid, name: 'x', variables });
    expect((await bad([{ key: 'a b', value: '' }])).status).toBe(400);
    expect((await bad([{ key: 'a' }, { key: 'a' }])).status).toBe(400);
    expect((await bad('nope')).status).toBe(400);
    const u = await call('PATCH', `/environments/${e.body.id}`, {
      version: 1,
      variables: [{ key: 'token', value: 'xyz', secret: true }],
    });
    expect(u.body).toMatchObject({ version: 2, variables: [{ key: 'token', value: '', secret: true }] });
    expect((await call('GET', `/environments?workspaceId=${wid}`)).body).toEqual([u.body]);
    expect((await call('DELETE', `/environments/${e.body.id}?version=1`)).status).toBe(409);
    expect((await call('DELETE', `/environments/${e.body.id}?version=2`)).status).toBe(204);
  });

  it('asks authorize for every workspace and action', async () => {
    const calls: [string, string | null][] = [];
    const authorize = vi.fn((req: IncomingMessage, action: string, workspaceId: string | null) => {
      calls.push([action, workspaceId]);
      return req.headers['x-role'] === 'admin' || (action === 'read' && req.headers['x-role'] === 'viewer');
    });
    await start({ authorize });
    const as = (role: string) => ({ ...json, 'x-role': role });
    expect((await call('GET', '/workspaces', undefined, as('nobody'))).body).toEqual([]);
    expect((await call('GET', '/workspaces', undefined, as('viewer'))).body).toHaveLength(1);
    expect((await call('GET', `/nodes?workspaceId=${wid}`, undefined, as('nobody'))).status).toBe(403);
    expect((await call('GET', `/nodes?workspaceId=${wid}`, undefined, as('viewer'))).status).toBe(200);
    const node = { workspaceId: wid, parentId: null, kind: 'collection', name: 'C' };
    expect((await call('POST', '/nodes', node, as('viewer'))).status).toBe(403);
    expect((await call('POST', '/workspaces', { name: 'W' }, as('viewer'))).status).toBe(403);
    const c = await call('POST', '/nodes', node, as('admin'));
    expect(c.status).toBe(201);
    expect((await call('PATCH', `/nodes/${c.body.id}`, { version: 1, name: 'x' }, as('viewer'))).status).toBe(403);
    expect((await call('DELETE', `/nodes/${c.body.id}?version=1`, undefined, as('viewer'))).status).toBe(403);
    expect(calls).toContainEqual(['write', null]);
    expect(calls).toContainEqual(['write', wid]);
    expect(calls).toContainEqual(['read', wid]);
  });

  it('checks the body: JSON only, size limit', async () => {
    await start({ maxBodyBytes: 200 });
    const node = { workspaceId: wid, parentId: null, kind: 'collection', name: 'C' };
    expect((await call('POST', '/nodes', node, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await call('POST', '/nodes', '{nope')).status).toBe(400);
    expect((await call('POST', '/nodes', { ...node, name: 'x'.repeat(190) })).status).toBe(413);
    expect((await call('POST', '/nodes', [])).status).toBe(400);
  });

  it('uses a body that a parser already read', async () => {
    const handler = createCollectionsHandler({ store, authorize: () => true });
    server = createServer((req, res) => {
      (req as IncomingMessage & { body?: unknown }).body = {
        workspaceId: wid,
        parentId: null,
        kind: 'collection',
        name: 'Parsed',
      };
      handler(req, res);
    });
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const res = await call('POST', '/nodes', 'ignored');
    expect(res.body).toMatchObject({ name: 'Parsed' });
  });

  it('strips basePath, and passes unknown routes to next', async () => {
    await start({ basePath: '/api/collections/' }, '/api/collections');
    expect((await call('GET', '/workspaces')).status).toBe(200);
    expect((await call('GET', '/unknown')).status).toBe(404);
    expect((await fetch(base.replace('/api/collections', '') + '/workspaces')).status).toBe(404);

    const next = vi.fn();
    const handler = createCollectionsHandler({ store, authorize: () => true });
    const res = { statusCode: 0, setHeader() {}, end: vi.fn(), headersSent: false };
    handler({ method: 'GET', url: '/other', headers: {} } as any, res as any, next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith());
    expect(res.end).not.toHaveBeenCalled();
  });

  it('answers 500 (or calls next with the error) when the store fails', async () => {
    const broken = Promise.reject(new Error('cannot open'));
    await start({ store: broken });
    const res = await call('GET', '/workspaces');
    expect(res).toMatchObject({ status: 500, body: { error: 'The collections server failed.' } });
  });

  it('imports whole trees in one call, checked before anything is stored', async () => {
    await start();
    const tree = {
      name: 'Shop',
      children: [
        {
          kind: 'folder',
          name: 'F',
          children: [{ kind: 'request', name: 'R', request: { query: '{ a }', headers: '{"Cookie": "a"}' } }],
        },
        { kind: 'request', name: 'Top', request: { query: '{ b }' } },
      ],
    };
    const ok = await call('POST', '/import', { workspaceId: wid, collections: [tree] });
    expect(ok.status).toBe(201);
    expect(ok.body.map((n: CollectionNode) => [n.kind, n.name])).toEqual([
      ['collection', 'Shop'],
      ['folder', 'F'],
      ['request', 'R'],
      ['request', 'Top'],
    ]);
    expect(ok.body[2].request.headers).toBe(''); // credential header removed by the server
    expect(ok.body[2].parentId).toBe(ok.body[1].id);

    // A bad item anywhere: nothing is stored.
    const bad = await call('POST', '/import', {
      workspaceId: wid,
      collections: [{ name: 'X', children: [{ kind: 'request', name: 'R', children: [], request: { query: 1 } }] }],
    });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain('request.query');
    const nested = await call('POST', '/import', {
      workspaceId: wid,
      collections: [{ name: 'X', children: [{ kind: 'collection', name: 'Inner' }] }],
    });
    expect(nested.status).toBe(400);
    expect((await store.listNodes(wid)).map(n => n.name)).toEqual(['Shop', 'F', 'R', 'Top']);

    server?.close();
    await start({ authorize: (_req, action) => action === 'read' });
    expect((await call('POST', '/import', { workspaceId: wid, collections: [tree] })).status).toBe(403);
  });
});

describe('REST requests (COL-12)', () => {
  it('answers GET /info with the http feature, without asking authorize', async () => {
    const authorize = vi.fn(() => false);
    await start({ authorize });
    const res = await call('GET', '/info');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ features: ['http'] });
    expect(authorize).not.toHaveBeenCalled();
  });

  it('validates REST requests and removes literal credentials from the URL, headers and form rows', async () => {
    await start();
    const c = await call('POST', '/nodes', { workspaceId: wid, parentId: null, kind: 'collection', name: 'C' });
    const created = await call('POST', '/nodes', {
      workspaceId: wid,
      parentId: c.body.id,
      kind: 'request',
      name: 'Books',
      request: {
        type: 'http',
        method: 'POST',
        url: '{{baseUrl}}/books?api_key=abc123&author=ann&token={{token}}#top',
        headers: '{"Authorization": "Bearer literal", "X-Key": "{{key}}", "Accept": "*/*"}',
        bodyType: 'x-www-form-urlencoded',
        formFields: [
          { key: 'password', value: 'hunter2', type: 'text', enabled: true },
          { key: 'name', value: 'x' },
          { key: 'avatar', value: 'a.png', type: 'file', enabled: false },
        ],
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.request).toEqual({
      type: 'http',
      method: 'POST',
      url: '{{baseUrl}}/books?author=ann&token={{token}}#top',
      headers: JSON.stringify({ 'X-Key': '{{key}}', Accept: '*/*' }, null, 2),
      bodyType: 'x-www-form-urlencoded',
      body: '',
      formFields: [
        { key: 'name', value: 'x', type: 'text', enabled: true },
        { key: 'avatar', value: 'a.png', type: 'file', enabled: false },
      ],
      fileName: '',
      description: '',
    });
    expect(JSON.stringify(await store.listNodes(wid))).not.toMatch(/abc123|literal|hunter2/);

    const bad = async (request: unknown) =>
      (await call('POST', '/nodes', { workspaceId: wid, parentId: c.body.id, kind: 'request', name: 'X', request }))
        .body.error;
    expect(await bad({ type: 'http', method: 'TRACE' })).toMatch(/request.method/);
    expect(await bad({ type: 'http', bodyType: 'yaml' })).toMatch(/request.bodyType/);
    expect(await bad({ type: 'http', url: 'x'.repeat(8 * 1024 + 1) })).toMatch(/request.url/);
    expect(await bad({ type: 'http', formFields: Array(101).fill({ key: 'a' }) })).toMatch(/at most 100/);
    expect(await bad({ type: 'http', formFields: [{ key: 'a', type: 'blob' }] })).toMatch(/text or file/);
    expect(await bad({ type: 'soap' })).toMatch(/graphql or http/);
  });

  it('imports trees with REST requests', async () => {
    await start();
    const res = await call('POST', '/import', {
      workspaceId: wid,
      collections: [
        {
          name: 'Mixed',
          children: [
            { kind: 'request', name: 'G', request: { query: '{ a }' } },
            { kind: 'request', name: 'H', request: { type: 'http', method: 'DELETE', url: '/x/{{id}}' } },
          ],
        },
      ],
    });
    expect(res.status).toBe(201);
    const nodes = res.body as CollectionNode[];
    expect(nodes.find(n => n.name === 'H')!.request).toMatchObject({
      type: 'http',
      method: 'DELETE',
      url: '/x/{{id}}',
    });
    expect(nodes.find(n => n.name === 'G')!.request).toMatchObject({ query: '{ a }' });
  });
});
