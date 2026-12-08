// Local adapter: one browser, in the explorer's localStorage through `api.storage` (under
// `<storageKey>:plugin:collections:`). For trying the plugin and for tests; a team uses the server entry.
import type { CollectionNode, Environment, EnvironmentVariable, Workspace } from '../../shared/types';
import {
  ConflictError,
  type CollectionsAdapter,
  type EnvironmentChanges,
  type NewEnvironment,
  type NewNode,
  type NodeChanges,
} from './types';

export interface KeyValueStorage {
  get<T = unknown>(key: string): T | null;
  set(key: string, value: unknown): boolean;
}

interface LocalData {
  version: 1;
  workspaces: Workspace[];
  nodes: CollectionNode[];
  /** Absent in data written before environments (COL-04). */
  environments?: Environment[];
}

const KEY = 'local-data';
export const LOCAL_WORKSPACE: Workspace = { id: 'local', name: 'My collections' };

export function newId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function createLocalAdapter(storage: KeyValueStorage): CollectionsAdapter {
  const read = (): LocalData => {
    const data = storage.get<LocalData>(KEY);
    if (data && data.version === 1 && Array.isArray(data.nodes)) {
      return { ...data, environments: Array.isArray(data.environments) ? data.environments : [] };
    }
    return { version: 1, workspaces: [LOCAL_WORKSPACE], nodes: [], environments: [] };
  };
  const write = (data: LocalData) => {
    if (!storage.set(KEY, data)) throw new Error('Could not save: the browser storage is full or blocked.');
  };
  const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  // Secret values never reach the adapter's data, even when a caller forgets to blank them.
  const blankSecrets = (variables: EnvironmentVariable[]): EnvironmentVariable[] =>
    variables.map(v => ({ key: String(v.key), value: v.secret ? '' : String(v.value ?? ''), secret: !!v.secret }));
  const findEnvironment = (data: LocalData, id: string, version: number) => {
    const env = data.environments!.find(e => e.id === id);
    if (!env || env.version !== version) throw new ConflictError(env ? copy(env) : null);
    return env;
  };
  const find = (data: LocalData, id: string, version: number) => {
    const node = data.nodes.find(n => n.id === id);
    if (!node || node.version !== version) throw new ConflictError(node ? copy(node) : null);
    return node;
  };

  return {
    async listWorkspaces() {
      return copy(read().workspaces);
    },
    async listNodes(workspaceId) {
      return copy(read().nodes.filter(n => n.workspaceId === workspaceId));
    },
    async createNode(input: NewNode) {
      const data = read();
      if (input.parentId && !data.nodes.some(n => n.id === input.parentId)) throw new ConflictError(null);
      const siblings = data.nodes.filter(n => n.workspaceId === input.workspaceId && n.parentId === input.parentId);
      const node: CollectionNode = {
        id: newId(),
        workspaceId: input.workspaceId,
        parentId: input.parentId,
        kind: input.kind,
        name: input.name,
        position: input.position ?? Math.max(-1, ...siblings.map(n => n.position)) + 1,
        version: 1,
        updatedAt: new Date().toISOString(),
        ...(input.kind === 'request' && input.request ? { request: copy(input.request) } : {}),
      };
      data.nodes.push(node);
      write(data);
      return copy(node);
    },
    async updateNode(id: string, version: number, changes: NodeChanges) {
      const data = read();
      const node = find(data, id, version);
      if (changes.name !== undefined) node.name = changes.name;
      if (changes.parentId !== undefined) node.parentId = changes.parentId;
      if (changes.position !== undefined) node.position = changes.position;
      if (changes.request !== undefined && node.kind === 'request') node.request = copy(changes.request);
      node.version++;
      node.updatedAt = new Date().toISOString();
      write(data);
      return copy(node);
    },
    async removeNode(id: string, version: number) {
      const data = read();
      find(data, id, version);
      const gone = new Set([id]);
      // Children may come before or after their parent in the list: repeat until nothing is added.
      for (let added = true; added;) {
        added = false;
        for (const n of data.nodes) {
          if (n.parentId && gone.has(n.parentId) && !gone.has(n.id)) {
            gone.add(n.id);
            added = true;
          }
        }
      }
      data.nodes = data.nodes.filter(n => !gone.has(n.id));
      write(data);
    },
    async listEnvironments(workspaceId) {
      return copy(read().environments!.filter(e => e.workspaceId === workspaceId));
    },
    async createEnvironment(input: NewEnvironment) {
      const data = read();
      const env: Environment = {
        id: newId(),
        workspaceId: input.workspaceId,
        name: input.name,
        variables: blankSecrets(input.variables),
        version: 1,
      };
      data.environments!.push(env);
      write(data);
      return copy(env);
    },
    async updateEnvironment(id: string, version: number, changes: EnvironmentChanges) {
      const data = read();
      const env = findEnvironment(data, id, version);
      if (changes.name !== undefined) env.name = changes.name;
      if (changes.variables !== undefined) env.variables = blankSecrets(changes.variables);
      env.version++;
      write(data);
      return copy(env);
    },
    async removeEnvironment(id: string, version: number) {
      const data = read();
      findEnvironment(data, id, version);
      data.environments = data.environments!.filter(e => e.id !== id);
      write(data);
    },
  };
}
