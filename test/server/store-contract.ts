// Contract suite: every CollectionStore driver must pass it (docs/PLAN.md, COL-05 and COL-06).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StoreConflictError, type CollectionStore } from '../../src/server/index';

const request = { query: '{ a }', variables: '', headers: '', operationName: null, description: '' };

export function storeContract(name: string, open: () => Promise<CollectionStore>) {
  describe(`CollectionStore contract: ${name}`, () => {
    let store: CollectionStore;
    let wid: string;
    beforeEach(async () => {
      store = await open();
      wid = (await store.listWorkspaces())[0]!.id;
    });
    afterEach(async () => {
      await store.close();
    });

    it('starts with one workspace and can create more', async () => {
      const first = await store.listWorkspaces();
      expect(first).toEqual([{ id: wid, name: 'Team collections' }]);
      const other = await store.createWorkspace('Other');
      expect(await store.getWorkspace(other.id)).toEqual(other);
      expect(await store.getWorkspace('missing')).toBeNull();
      expect((await store.listWorkspaces()).map(w => w.name)).toEqual(['Team collections', 'Other']);
    });

    it('creates nodes with ids, versions and positions after the last sibling', async () => {
      const c = await store.createNode({ workspaceId: wid, parentId: null, kind: 'collection', name: 'C' });
      expect(c).toMatchObject({
        workspaceId: wid,
        parentId: null,
        kind: 'collection',
        name: 'C',
        position: 0,
        version: 1,
      });
      expect(c.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(Date.parse(c.updatedAt)).not.toBeNaN();
      expect(c.request).toBeUndefined();
      const r1 = await store.createNode({ workspaceId: wid, parentId: c.id, kind: 'request', name: 'R1', request });
      const r2 = await store.createNode({ workspaceId: wid, parentId: c.id, kind: 'request', name: 'R2', request });
      const f = await store.createNode({ workspaceId: wid, parentId: c.id, kind: 'folder', name: 'F', position: 10 });
      expect([r1.position, r2.position, f.position]).toEqual([0, 1, 10]);
      expect(r1.request).toEqual(request);
      expect(await store.getNode(r1.id)).toEqual(r1);
      expect(await store.getNode('missing')).toBeNull();
      expect((await store.listNodes(wid)).map(n => n.name).sort()).toEqual(['C', 'F', 'R1', 'R2']);
      const other = await store.createWorkspace('Other');
      expect(await store.listNodes(other.id)).toEqual([]);
    });

    it('updates with the current version only', async () => {
      const c = await store.createNode({ workspaceId: wid, parentId: null, kind: 'collection', name: 'C' });
      const r = await store.createNode({ workspaceId: wid, parentId: c.id, kind: 'request', name: 'R', request });
      const changed = { ...request, query: '{ b }', captures: [{ variable: 't', path: 'data.t', secret: true }] };
      const u = await store.updateNode(r.id, 1, { name: 'R2', request: changed, position: 5 });
      expect(u).toMatchObject({ name: 'R2', version: 2, position: 5, request: changed });
      const err = await store.updateNode(r.id, 1, { name: 'stale' }).catch(e => e);
      expect(err).toBeInstanceOf(StoreConflictError);
      expect(err.current).toEqual(u);
      const moved = await store.updateNode(r.id, 2, { parentId: null });
      expect(moved.parentId).toBeNull();
      const gone = await store.updateNode('missing', 1, { name: 'x' }).catch(e => e);
      expect(gone).toBeInstanceOf(StoreConflictError);
      expect(gone.current).toBeNull();
    });

    it('stores REST requests next to GraphQL requests (COL-12)', async () => {
      const c = await store.createNode({ workspaceId: wid, parentId: null, kind: 'collection', name: 'C' });
      const http = {
        type: 'http' as const,
        method: 'POST' as const,
        url: '{{baseUrl}}/books?page=1',
        headers: '{"Accept": "application/json"}',
        bodyType: 'form-data' as const,
        body: '',
        formFields: [
          { key: 'title', value: '{{title}}', type: 'text' as const, enabled: true },
          { key: 'cover', value: 'cover.png', type: 'file' as const, enabled: false },
        ],
        fileName: '',
        description: 'Upload',
        captures: [{ variable: 'bookId', path: 'body.id', secret: false }],
      };
      const r = await store.createNode({
        workspaceId: wid,
        parentId: c.id,
        kind: 'request',
        name: 'Upload',
        request: http,
      });
      expect(r.request).toEqual(http);
      expect((await store.getNode(r.id))!.request).toEqual(http);
      const g = await store.createNode({ workspaceId: wid, parentId: c.id, kind: 'request', name: 'G', request });
      expect(g.request).toEqual(request);
      const json = {
        ...http,
        method: 'PUT' as const,
        bodyType: 'json' as const,
        body: '{"id": {{id}}}',
        formFields: [],
      };
      const u = await store.updateNode(r.id, 1, { request: json });
      expect(u.request).toEqual(json);
      expect((await store.listNodes(wid)).find(n => n.id === r.id)!.request).toEqual(json);
    });

    it('removes a node with everything below it, with the current version only', async () => {
      const c = await store.createNode({ workspaceId: wid, parentId: null, kind: 'collection', name: 'C' });
      const f = await store.createNode({ workspaceId: wid, parentId: c.id, kind: 'folder', name: 'F' });
      await store.createNode({ workspaceId: wid, parentId: f.id, kind: 'request', name: 'R', request });
      const keep = await store.createNode({ workspaceId: wid, parentId: null, kind: 'collection', name: 'Keep' });
      await expect(store.removeNode(c.id, 2)).rejects.toBeInstanceOf(StoreConflictError);
      await store.removeNode(c.id, 1);
      expect(await store.listNodes(wid)).toEqual([keep]);
      await expect(store.removeNode(c.id, 1)).rejects.toBeInstanceOf(StoreConflictError);
    });

    it('stores environments with versions', async () => {
      const variables = [
        { key: 'url', value: 'http://x', secret: false },
        { key: 'token', value: '', secret: true },
      ];
      const e = await store.createEnvironment({ workspaceId: wid, name: 'Dev', variables });
      expect(e).toMatchObject({ workspaceId: wid, name: 'Dev', variables, version: 1 });
      expect(await store.getEnvironment(e.id)).toEqual(e);
      expect(await store.listEnvironments(wid)).toEqual([e]);
      const u = await store.updateEnvironment(e.id, 1, { name: 'Development', variables: [] });
      expect(u).toMatchObject({ name: 'Development', variables: [], version: 2 });
      const err = await store.updateEnvironment(e.id, 1, { name: 'x' }).catch(x => x);
      expect(err).toBeInstanceOf(StoreConflictError);
      expect(err.current).toEqual(u);
      await expect(store.removeEnvironment(e.id, 1)).rejects.toBeInstanceOf(StoreConflictError);
      await store.removeEnvironment(e.id, 2);
      expect(await store.listEnvironments(wid)).toEqual([]);
      expect(await store.getEnvironment(e.id)).toBeNull();
    });
  });
}
