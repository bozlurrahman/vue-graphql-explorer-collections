import { describe, expect, it } from 'vitest';
import { ConflictError, createLocalAdapter } from '../src/index';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    get: <T>(k: string) => (data.has(k) ? (JSON.parse(data.get(k)!) as T) : null),
    set: (k: string, v: unknown) => (data.set(k, JSON.stringify(v)), true),
  };
}

const request = { query: '{ a }', variables: '', headers: '', operationName: null, description: '' };

describe('local adapter', () => {
  it('has one workspace and keeps a tree with positions', async () => {
    const adapter = createLocalAdapter(memoryStorage());
    const [ws] = await adapter.listWorkspaces();
    expect(ws).toEqual({ id: 'local', name: 'My collections' });

    const c = await adapter.createNode({ workspaceId: 'local', parentId: null, kind: 'collection', name: 'Books' });
    const r1 = await adapter.createNode({
      workspaceId: 'local',
      parentId: c.id,
      kind: 'request',
      name: 'One',
      request,
    });
    const r2 = await adapter.createNode({
      workspaceId: 'local',
      parentId: c.id,
      kind: 'request',
      name: 'Two',
      request,
    });
    expect([c.version, r1.position, r2.position]).toEqual([1, 0, 1]);
    expect(r1.request).toEqual(request);
    expect(c.request).toBeUndefined();
    expect(await adapter.listNodes('local')).toHaveLength(3);
    expect(await adapter.listNodes('other')).toHaveLength(0);
  });

  it('updates with a version check', async () => {
    const adapter = createLocalAdapter(memoryStorage());
    const c = await adapter.createNode({ workspaceId: 'local', parentId: null, kind: 'collection', name: 'A' });
    const renamed = await adapter.updateNode(c.id, 1, { name: 'B' });
    expect([renamed.name, renamed.version]).toEqual(['B', 2]);
    const error = await adapter.updateNode(c.id, 1, { name: 'C' }).catch(e => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.current).toMatchObject({ name: 'B', version: 2 });
  });

  it('removes a node with everything below it', async () => {
    const adapter = createLocalAdapter(memoryStorage());
    const c = await adapter.createNode({ workspaceId: 'local', parentId: null, kind: 'collection', name: 'A' });
    const f = await adapter.createNode({ workspaceId: 'local', parentId: c.id, kind: 'folder', name: 'F' });
    await adapter.createNode({ workspaceId: 'local', parentId: f.id, kind: 'request', name: 'R', request });
    const other = await adapter.createNode({ workspaceId: 'local', parentId: null, kind: 'collection', name: 'B' });
    await adapter.removeNode(c.id, c.version);
    expect((await adapter.listNodes('local')).map(n => n.id)).toEqual([other.id]);
    expect(await adapter.removeNode(c.id, 1).catch(e => e)).toBeInstanceOf(ConflictError);
  });

  it('reports when the storage refuses to save', async () => {
    const adapter = createLocalAdapter({ get: () => null, set: () => false });
    await expect(
      adapter.createNode({ workspaceId: 'local', parentId: null, kind: 'collection', name: 'A' }),
    ).rejects.toThrow(/storage is full or blocked/);
  });
});
