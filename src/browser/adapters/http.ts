// HTTP adapter: talks to `createCollectionsHandler` (the server entry) at `url`. Sends the host's headers
// (`api.host.getHeaders()`), so the host's auth works unchanged. Never stores them.
import type { CollectionNode, Environment, Workspace } from '../../shared/types';
import { ConflictError, type CollectionsAdapter } from './types';

export interface HttpAdapterOptions {
  /** Base URL of the handler, for example `/explorer-collections`. */
  url: string;
  /** Headers for every call (the host's auth). */
  getHeaders?: () => Promise<Record<string, string>> | Record<string, string>;
  /** For tests. Default: the global `fetch`. */
  fetch?: typeof fetch;
}

export function createHttpAdapter(options: HttpAdapterOptions): CollectionsAdapter {
  const base = options.url.replace(/\/+$/, '');
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json', ...(await options.getHeaders?.()) };
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await doFetch(base + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error('Could not reach the collections server.');
    }
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // Not JSON (a proxy error page): reported by status below.
    }
    if (res.status === 409) {
      throw new ConflictError(((data as { current?: CollectionNode | Environment | null })?.current ?? null) || null);
    }
    if (!res.ok) {
      const message = (data as { error?: unknown })?.error;
      throw new Error(
        typeof message === 'string' ? message : `The collections server answered ${res.status} ${res.statusText}.`,
      );
    }
    return data as T;
  }

  const q = encodeURIComponent;
  let features: Promise<string[]> | null = null;
  return {
    // Read once. A server from before `GET /info` (0.1.x) answers 404: it stores GraphQL requests only.
    features: () =>
      (features ??= call<{ features?: unknown }>('GET', '/info').then(
        info => (Array.isArray(info?.features) ? info.features.filter((f): f is string => typeof f === 'string') : []),
        error => {
          features = null;
          if (error instanceof Error && /\b404\b|Not found/i.test(error.message)) return [];
          throw error;
        },
      )),
    listWorkspaces: () => call<Workspace[]>('GET', '/workspaces'),
    listNodes: workspaceId => call<CollectionNode[]>('GET', `/nodes?workspaceId=${q(workspaceId)}`),
    createNode: input => call<CollectionNode>('POST', '/nodes', input),
    updateNode: (id, version, changes) => call<CollectionNode>('PATCH', `/nodes/${q(id)}`, { ...changes, version }),
    removeNode: async (id, version) => {
      await call('DELETE', `/nodes/${q(id)}?version=${version}`);
    },
    // One call per collection, so a large import stays below the server's body limit.
    importNodes: async (workspaceId, collections) => {
      const created: CollectionNode[] = [];
      for (const collection of collections) {
        created.push(...(await call<CollectionNode[]>('POST', '/import', { workspaceId, collections: [collection] })));
      }
      return created;
    },
    listEnvironments: workspaceId => call<Environment[]>('GET', `/environments?workspaceId=${q(workspaceId)}`),
    createEnvironment: input => call<Environment>('POST', '/environments', input),
    updateEnvironment: (id, version, changes) =>
      call<Environment>('PATCH', `/environments/${q(id)}`, { ...changes, version }),
    removeEnvironment: async (id, version) => {
      await call('DELETE', `/environments/${q(id)}?version=${version}`);
    },
  };
}
