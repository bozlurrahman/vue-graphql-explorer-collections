// `createCollectionsHandler`: the JSON REST API the HTTP adapter talks to. A `(req, res, next)` function for
// Express, Connect, Nest (`app.use`) or plain `node:http`. Never logs; never echoes values back.
//
//   GET    /info                               { features }: what this server stores ('http': REST requests). No
//                                              data, so no `authorize` call; the HTTP adapter reads it once.
//   GET    /workspaces                         list (only those `authorize(req, 'read', id)` allows)
//   POST   /workspaces           { name }      create (`authorize(req, 'write', null)`)
//   GET    /nodes?workspaceId=                 tree of one workspace
//   POST   /nodes                { workspaceId, parentId, kind, name, position?, request? }
//   PATCH  /nodes/:id            { version, name?, parentId?, position?, request? }
//   DELETE /nodes/:id?version=                 with everything below it
//   GET    /environments?workspaceId=
//   POST   /environments         { workspaceId, name, variables }
//   PATCH  /environments/:id     { version, name?, variables? }
//   DELETE /environments/:id?version=
//   POST   /import               { workspaceId, collections: PortableNode[] }   creates whole trees, answers the nodes
//
// A stale `version` (or an item deleted meanwhile) answers 409 with `{ error, current }`.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createTrees } from '../shared/export';
import type { CollectionNode } from '../shared/types';
import { StoreConflictError, type CollectionStore } from './store';
import * as check from './validate';
import { InputError } from './validate';

export type CollectionsAction = 'read' | 'write';

export interface CollectionsHandlerOptions {
  /** From `createStore(url)`, or any object that implements `CollectionStore`. */
  store: CollectionStore | Promise<CollectionStore>;
  /**
   * Decides who may read or write a workspace. Required: the handler never runs open. `workspaceId` is null only
   * for creating a workspace. Return false to answer 403.
   */
  authorize: (
    req: IncomingMessage,
    action: CollectionsAction,
    workspaceId: string | null,
  ) => boolean | Promise<boolean>;
  /**
   * Path prefix to remove from `req.url`, for plain `node:http` servers. Express and Connect remove the mount path
   * themselves; leave it out there.
   */
  basePath?: string;
  /** Largest accepted request body. Default 1 MiB. */
  maxBodyBytes?: number;
}

export type CollectionsHandler = (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void;

const PREFIX = '[vue-graphql-explorer-collections]';

/** What this server stores, answered by `GET /info`. `http`: REST requests (COL-12). */
export const SERVER_FEATURES: readonly string[] = ['http'];
const MAX_DEPTH = 100;

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(status === 204 ? undefined : JSON.stringify(body));
}

async function readBody(req: IncomingMessage, max: number): Promise<unknown> {
  // A body parser (express.json and the like) may have run before this handler.
  const parsed = (req as IncomingMessage & { body?: unknown }).body;
  if (parsed !== undefined && !(typeof parsed === 'string' || parsed instanceof Uint8Array)) return parsed;
  let raw: string;
  if (parsed !== undefined) {
    raw = typeof parsed === 'string' ? parsed : Buffer.from(parsed).toString('utf8');
    if (Buffer.byteLength(raw) > max) throw new InputError('The request body is too large.', 413);
  } else {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
      size += buf.length;
      if (size > max) throw new InputError('The request body is too large.', 413);
      chunks.push(buf);
    }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new InputError('The request body is not JSON.');
  }
}

export function createCollectionsHandler(options: CollectionsHandlerOptions): CollectionsHandler {
  if (typeof options?.authorize !== 'function') {
    throw new TypeError(
      `${PREFIX} createCollectionsHandler needs an \`authorize(req, action, workspaceId)\` function, so the ` +
        'collections API never runs without access checks.',
    );
  }
  if (!options.store || typeof (options.store as { then?: unknown }).then !== 'function') {
    if (!options.store || typeof (options.store as CollectionStore).listNodes !== 'function') {
      throw new TypeError(`${PREFIX} createCollectionsHandler needs a \`store\`, for example createStore(url).`);
    }
  }
  const authorize = options.authorize;
  const maxBodyBytes = options.maxBodyBytes ?? 1024 * 1024;
  const basePath = (options.basePath ?? '').replace(/\/+$/, '');
  const storePromise = Promise.resolve(options.store);
  // A store that fails to open answers 500 on every request; the rejection is handled here, not left unhandled.
  storePromise.catch(() => undefined);

  async function allow(req: IncomingMessage, action: CollectionsAction, workspaceId: string | null) {
    if (!(await authorize(req, action, workspaceId))) throw new InputError('Not allowed.', 403);
  }

  async function workspaceOf(store: CollectionStore, workspaceId: string) {
    const workspace = await store.getWorkspace(workspaceId);
    if (!workspace) throw new InputError('No such workspace.', 404);
    return workspace;
  }

  /** Checks that `kind` may sit under `parentId` in `workspaceId`. */
  async function checkParent(
    store: CollectionStore,
    workspaceId: string,
    kind: CollectionNode['kind'],
    parentId: string | null,
  ): Promise<CollectionNode | null> {
    if (kind === 'collection') {
      if (parentId !== null) throw new InputError('A collection sits at the top: `parentId` must be null.');
      return null;
    }
    if (parentId === null) throw new InputError(`A ${kind} needs a \`parentId\` (a collection or folder).`);
    const parent = await store.getNode(parentId);
    if (!parent || parent.workspaceId !== workspaceId) throw new StoreConflictError(null);
    if (parent.kind === 'request') throw new InputError('A request cannot hold other items.');
    return parent;
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams) {
    const store = await storePromise;
    const method = (req.method ?? 'GET').toUpperCase();
    const [resource, itemId, extra] = path.split('/').filter(Boolean).map(decodeURIComponent);
    if (extra !== undefined) return false;

    // Writes must be JSON: a cross-site form cannot send that without a CORS preflight.
    if ((method === 'POST' || method === 'PATCH') && !/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      throw new InputError('Send JSON (`content-type: application/json`).', 415);
    }

    if (resource === 'info' && itemId === undefined && method === 'GET') {
      return (send(res, 200, { features: [...SERVER_FEATURES] }), true);
    }

    if (resource === 'workspaces' && itemId === undefined) {
      if (method === 'GET') {
        const all = await store.listWorkspaces();
        const allowed = [];
        for (const w of all) if (await authorize(req, 'read', w.id)) allowed.push(w);
        return (send(res, 200, allowed), true);
      }
      if (method === 'POST') {
        const body = check.object(await readBody(req, maxBodyBytes));
        const name = check.name(body.name);
        await allow(req, 'write', null);
        return (send(res, 201, await store.createWorkspace(name)), true);
      }
      return false;
    }

    if (resource === 'nodes') {
      if (itemId === undefined && method === 'GET') {
        const workspaceId = check.id(query.get('workspaceId') ?? undefined, 'workspaceId');
        await allow(req, 'read', workspaceId);
        await workspaceOf(store, workspaceId);
        return (send(res, 200, await store.listNodes(workspaceId)), true);
      }
      if (itemId === undefined && method === 'POST') {
        const input = check.newNode(await readBody(req, maxBodyBytes));
        await allow(req, 'write', input.workspaceId);
        await workspaceOf(store, input.workspaceId);
        await checkParent(store, input.workspaceId, input.kind, input.parentId);
        return (send(res, 201, await store.createNode(input)), true);
      }
      if (itemId !== undefined && method === 'PATCH') {
        const body = check.object(await readBody(req, maxBodyBytes));
        const version = check.version(body.version);
        const changes = check.nodeChanges(body);
        const node = await store.getNode(itemId);
        if (!node) throw new StoreConflictError(null);
        await allow(req, 'write', node.workspaceId);
        if (changes.request !== undefined && node.kind !== 'request') {
          throw new InputError('Only a request has `request`.');
        }
        if (changes.parentId !== undefined && changes.parentId !== node.parentId) {
          await checkParent(store, node.workspaceId, node.kind, changes.parentId);
          // Not into itself or anything below it.
          let depth = 0;
          for (let at = changes.parentId; at; at = (await store.getNode(at))?.parentId ?? null) {
            if (at === node.id) throw new InputError('An item cannot move into itself or its own folders.');
            if (++depth > MAX_DEPTH) throw new InputError('The tree is too deep.');
          }
        }
        return (send(res, 200, await store.updateNode(itemId, version, changes)), true);
      }
      if (itemId !== undefined && method === 'DELETE') {
        const version = check.version(query.get('version') ?? undefined);
        const node = await store.getNode(itemId);
        if (!node) throw new StoreConflictError(null);
        await allow(req, 'write', node.workspaceId);
        await store.removeNode(itemId, version);
        return (send(res, 204, null), true);
      }
      return false;
    }

    if (resource === 'import' && itemId === undefined && method === 'POST') {
      const body = check.object(await readBody(req, maxBodyBytes));
      const workspaceId = check.id(body.workspaceId, 'workspaceId');
      const collections = check.portableTrees(body.collections);
      await allow(req, 'write', workspaceId);
      await workspaceOf(store, workspaceId);
      const created = await createTrees(
        workspaceId,
        collections,
        input => store.createNode(input),
        (id, v) => store.removeNode(id, v),
      );
      return (send(res, 201, created), true);
    }

    if (resource === 'environments') {
      if (itemId === undefined && method === 'GET') {
        const workspaceId = check.id(query.get('workspaceId') ?? undefined, 'workspaceId');
        await allow(req, 'read', workspaceId);
        await workspaceOf(store, workspaceId);
        return (send(res, 200, await store.listEnvironments(workspaceId)), true);
      }
      if (itemId === undefined && method === 'POST') {
        const body = check.object(await readBody(req, maxBodyBytes));
        const workspaceId = check.id(body.workspaceId, 'workspaceId');
        const input = { workspaceId, name: check.name(body.name), variables: check.variables(body.variables ?? []) };
        await allow(req, 'write', workspaceId);
        await workspaceOf(store, workspaceId);
        return (send(res, 201, await store.createEnvironment(input)), true);
      }
      if (itemId !== undefined && method === 'PATCH') {
        const body = check.object(await readBody(req, maxBodyBytes));
        const version = check.version(body.version);
        const changes = check.environmentChanges(body);
        const env = await store.getEnvironment(itemId);
        if (!env) throw new StoreConflictError(null);
        await allow(req, 'write', env.workspaceId);
        return (send(res, 200, await store.updateEnvironment(itemId, version, changes)), true);
      }
      if (itemId !== undefined && method === 'DELETE') {
        const version = check.version(query.get('version') ?? undefined);
        const env = await store.getEnvironment(itemId);
        if (!env) throw new StoreConflictError(null);
        await allow(req, 'write', env.workspaceId);
        await store.removeEnvironment(itemId, version);
        return (send(res, 204, null), true);
      }
      return false;
    }
    return false;
  }

  return (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    let path = url.pathname;
    if (basePath) {
      if (path !== basePath && !path.startsWith(basePath + '/')) {
        if (next) next();
        else send(res, 404, { error: 'Not found.' });
        return;
      }
      path = path.slice(basePath.length) || '/';
    }
    route(req, res, path, url.searchParams).then(
      handled => {
        if (handled) return;
        if (next) next();
        else send(res, 404, { error: 'Not found.' });
      },
      (error: unknown) => {
        if (res.headersSent) return;
        if (error instanceof StoreConflictError)
          return send(res, 409, { error: error.message, current: error.current });
        if (error instanceof InputError) return send(res, error.status, { error: error.message });
        // Unexpected (database down, bug): the host's error handler gets it when there is one.
        if (next) next(error);
        else send(res, 500, { error: 'The collections server failed.' });
      },
    );
  };
}
