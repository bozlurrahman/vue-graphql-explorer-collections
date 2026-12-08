// MongoDB store (optional peer dependency `mongodb`). Collections `gx_workspaces`, `gx_nodes`, `gx_environments`
// and `gx_schema`, in the database the URL names. Indexes are created on open; a database written by a newer
// version refuses to open.
import type {
  CollectionNode,
  Environment,
  EnvironmentChanges,
  NewEnvironment,
  NewNode,
  NodeChanges,
  Workspace,
} from '../../shared/types';
import {
  DEFAULT_WORKSPACE_NAME,
  StoreConflictError,
  loadDriver,
  newId,
  subtreeIds,
  type CollectionStore,
} from '../store';

/** The `mongodb` driver is an optional peer, so its types are not imported. */
type Collection = any;

const SCHEMA_VERSION = 1;

type Doc<T> = Omit<T, 'id'> & { _id: string };
const fromDoc = <T>(doc: Doc<T> | null): T | null => {
  if (!doc) return null;
  const { _id, ...rest } = doc;
  return { id: _id, ...rest } as T;
};

/** Opens the database at `url` (`mongodb://…` or `mongodb+srv://…`); the database name comes from the URL path. */
export async function createMongoStore(url: string): Promise<CollectionStore> {
  const { MongoClient } = await loadDriver<{ MongoClient: new (url: string) => any }>('mongodb', 'The MongoDB store');
  const client = new MongoClient(url);
  await client.connect();
  const db = client.db();
  const workspaces: Collection = db.collection('gx_workspaces');
  const nodes: Collection = db.collection('gx_nodes');
  const environments: Collection = db.collection('gx_environments');

  try {
    const schema: Collection = db.collection('gx_schema');
    const row = await schema.findOne({ _id: 'schema' });
    const current = row ? Number(row.version) : 0;
    if (current > SCHEMA_VERSION) {
      throw new Error(
        `[vue-graphql-explorer-collections] The database schema is version ${current}, newer than this package ` +
          `knows (${SCHEMA_VERSION}). Update vue-graphql-explorer-collections; downgrades are not supported.`,
      );
    }
    if (current < 1) {
      await nodes.createIndex({ workspaceId: 1, parentId: 1 }, { name: 'gx_nodes_tree' });
      await environments.createIndex({ workspaceId: 1 }, { name: 'gx_environments_workspace' });
      // The first start of several servers at once: only one inserts the schema record and the workspace.
      const claimed = await schema
        .insertOne({ _id: 'schema', version: SCHEMA_VERSION })
        .then(() => true)
        .catch((e: { code?: number }) => (e.code === 11000 ? false : Promise.reject(e)));
      if (claimed) await workspaces.insertOne({ _id: newId(), name: DEFAULT_WORKSPACE_NAME });
    }
  } catch (error) {
    await client.close();
    throw error;
  }

  const now = () => new Date().toISOString();
  const nodeById = async (id: string) => fromDoc<CollectionNode>(await nodes.findOne({ _id: id }));
  const environmentById = async (id: string) => fromDoc<Environment>(await environments.findOne({ _id: id }));

  return {
    async listWorkspaces() {
      return ((await workspaces.find({}).sort({ _id: 1 }).toArray()) as Doc<Workspace>[]).map(d => fromDoc(d)!);
    },
    async getWorkspace(id) {
      return fromDoc<Workspace>(await workspaces.findOne({ _id: id }));
    },
    async createWorkspace(name) {
      const workspace = { id: newId(), name };
      await workspaces.insertOne({ _id: workspace.id, name });
      return workspace;
    },

    async listNodes(workspaceId) {
      const docs = (await nodes.find({ workspaceId }).sort({ position: 1, _id: 1 }).toArray()) as Doc<CollectionNode>[];
      return docs.map(d => fromDoc(d)!);
    },
    getNode: nodeById,
    async createNode(input: NewNode) {
      let position = input.position;
      if (position === undefined) {
        const last = await nodes
          .find({ workspaceId: input.workspaceId, parentId: input.parentId })
          .sort({ position: -1 })
          .limit(1)
          .next();
        position = last ? Number(last.position) + 1 : 0;
      }
      const id = newId();
      await nodes.insertOne({
        _id: id,
        workspaceId: input.workspaceId,
        parentId: input.parentId,
        kind: input.kind,
        name: input.name,
        position,
        version: 1,
        updatedAt: now(),
        ...(input.kind === 'request' && input.request ? { request: input.request } : {}),
      });
      return (await nodeById(id))!;
    },
    async updateNode(id: string, version: number, changes: NodeChanges) {
      const set: Record<string, unknown> = { updatedAt: now() };
      if (changes.name !== undefined) set.name = changes.name;
      if (changes.parentId !== undefined) set.parentId = changes.parentId;
      if (changes.position !== undefined) set.position = changes.position;
      const filter: Record<string, unknown> = { _id: id, version };
      // Only a request holds `request` (the handler checks it too).
      if (changes.request !== undefined) {
        const node = await nodeById(id);
        if (node?.kind === 'request') set.request = changes.request;
      }
      const result = await nodes.updateOne(filter, { $set: set, $inc: { version: 1 } });
      if (!result.matchedCount) throw new StoreConflictError(await nodeById(id));
      return (await nodeById(id))!;
    },
    async removeNode(id, version) {
      const node = await nodeById(id);
      if (!node || node.version !== version) throw new StoreConflictError(node);
      const pairs = (await nodes
        .find({ workspaceId: node.workspaceId }, { projection: { _id: 1, parentId: 1 } })
        .toArray()) as { _id: string; parentId: string | null }[];
      // The version check is in the delete itself, so a save between the read and here wins.
      const result = await nodes.deleteOne({ _id: id, version });
      if (!result.deletedCount) throw new StoreConflictError(await nodeById(id));
      const below = subtreeIds(
        pairs.map(p => [p._id, p.parentId]),
        id,
      ).slice(1);
      if (below.length) await nodes.deleteMany({ _id: { $in: below } });
    },

    async listEnvironments(workspaceId) {
      const docs = (await environments.find({ workspaceId }).sort({ name: 1, _id: 1 }).toArray()) as Doc<Environment>[];
      return docs.map(d => strip(fromDoc<Environment>(d)!));
    },
    getEnvironment: async id => {
      const env = await environmentById(id);
      return env ? strip(env) : null;
    },
    async createEnvironment(input: NewEnvironment) {
      const id = newId();
      await environments.insertOne({
        _id: id,
        workspaceId: input.workspaceId,
        name: input.name,
        variables: input.variables,
        version: 1,
        updatedAt: now(),
      });
      return strip((await environmentById(id))!);
    },
    async updateEnvironment(id: string, version: number, changes: EnvironmentChanges) {
      const set: Record<string, unknown> = { updatedAt: now() };
      if (changes.name !== undefined) set.name = changes.name;
      if (changes.variables !== undefined) set.variables = changes.variables;
      const result = await environments.updateOne({ _id: id, version }, { $set: set, $inc: { version: 1 } });
      if (!result.matchedCount) {
        const current = await environmentById(id);
        throw new StoreConflictError(current ? strip(current) : null);
      }
      return strip((await environmentById(id))!);
    },
    async removeEnvironment(id, version) {
      const result = await environments.deleteOne({ _id: id, version });
      if (!result.deletedCount) {
        const current = await environmentById(id);
        throw new StoreConflictError(current ? strip(current) : null);
      }
    },

    async close() {
      await client.close();
    },
  };
}

/** The data model has no `updatedAt` on environments; the document keeps it for the database's own use. */
function strip(env: Environment & { updatedAt?: unknown }): Environment {
  const { updatedAt: _updatedAt, ...rest } = env;
  return rest;
}
