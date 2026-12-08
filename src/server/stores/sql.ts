// PostgreSQL and MySQL/MariaDB store on Knex (optional peer dependencies `knex` plus `pg` or `mysql2`). Same tables
// as the SQLite store (`gx_` prefix), created and migrated on open. Migrations only add; a database written by a
// newer version refuses to open.
import type { EnvironmentChanges, NewEnvironment, NewNode, NodeChanges, Workspace } from '../../shared/types';
import {
  DEFAULT_WORKSPACE_NAME,
  StoreConflictError,
  loadDriver,
  newId,
  subtreeIds,
  type CollectionStore,
} from '../store';
import { toEnvironment, toNode, type EnvironmentRow, type NodeRow } from './rows';

/** The part of Knex this store uses (Knex is an optional peer, so its types are not imported). */
type Knex = any;

export type SqlClient = 'pg' | 'mysql2';

/** Each entry moves the schema one version up. Never change an entry that was released: add a new one. */
const MIGRATIONS: ((db: Knex) => Promise<void>)[] = [
  async db => {
    // MEDIUMTEXT on MySQL: TEXT holds only 64 KiB, a saved query may be 256 KiB. PostgreSQL ignores the type name.
    await db.schema.createTable('gx_workspaces', (t: any) => {
      t.string('id', 36).primary();
      t.string('name', 200).notNullable();
    });
    await db.schema.createTable('gx_nodes', (t: any) => {
      t.string('id', 36).primary();
      t.string('workspace_id', 36).notNullable().references('id').inTable('gx_workspaces');
      t.string('parent_id', 36).nullable();
      t.string('kind', 20).notNullable();
      t.string('name', 200).notNullable();
      t.double('position').notNullable();
      t.integer('version').notNullable();
      t.string('updated_at', 30).notNullable();
      t.text('request', 'mediumtext').nullable();
      t.index(['workspace_id', 'parent_id'], 'gx_nodes_tree');
    });
    await db.schema.createTable('gx_environments', (t: any) => {
      t.string('id', 36).primary();
      t.string('workspace_id', 36).notNullable().references('id').inTable('gx_workspaces');
      t.string('name', 200).notNullable();
      t.text('variables', 'mediumtext').notNullable();
      t.integer('version').notNullable();
      t.string('updated_at', 30).notNullable();
      t.index(['workspace_id'], 'gx_environments_workspace');
    });
  },
];

async function migrate(db: Knex) {
  if (!(await db.schema.hasTable('gx_schema'))) {
    await db.schema.createTable('gx_schema', (t: any) => t.integer('version').notNullable());
  }
  const row = await db('gx_schema').first('version');
  const current = row ? Number(row.version) : 0;
  if (current > MIGRATIONS.length) {
    throw new Error(
      `[vue-graphql-explorer-collections] The database schema is version ${current}, newer than this package ` +
        `knows (${MIGRATIONS.length}). Update vue-graphql-explorer-collections; downgrades are not supported.`,
    );
  }
  // MySQL commits DDL at once, so each step records its version right after it: a failed start resumes there.
  for (let v = current; v < MIGRATIONS.length; v++) {
    await MIGRATIONS[v]!(db);
    if (v === 0) {
      await db('gx_workspaces').insert({ id: newId(), name: DEFAULT_WORKSPACE_NAME });
      await db('gx_schema').insert({ version: 1 });
    } else {
      await db('gx_schema').update({ version: v + 1 });
    }
  }
}

/** Opens (and creates or migrates) the database at `url` (`postgres://…` or `mysql://…`). */
export async function createSqlStore(client: SqlClient, url: string): Promise<CollectionStore> {
  const knexModule = await loadDriver<{ default: (config: object) => Knex }>('knex', 'The PostgreSQL and MySQL stores');
  await loadDriver(client, client === 'pg' ? 'The PostgreSQL store' : 'The MySQL/MariaDB store');
  const db: Knex = knexModule.default({ client, connection: url, pool: { min: 0, max: 10 } });
  try {
    await migrate(db);
  } catch (error) {
    await db.destroy();
    throw error;
  }

  const now = () => new Date().toISOString();
  const nodeById = async (id: string) => {
    const row = (await db('gx_nodes').where({ id }).first()) as NodeRow | undefined;
    return row ? toNode(row) : null;
  };
  const environmentById = async (id: string) => {
    const row = (await db('gx_environments').where({ id }).first()) as EnvironmentRow | undefined;
    return row ? toEnvironment(row) : null;
  };

  return {
    async listWorkspaces() {
      return (await db('gx_workspaces').select('id', 'name').orderBy('id')) as Workspace[];
    },
    async getWorkspace(id) {
      return ((await db('gx_workspaces').select('id', 'name').where({ id }).first()) as Workspace | undefined) ?? null;
    },
    async createWorkspace(name) {
      const workspace = { id: newId(), name };
      await db('gx_workspaces').insert(workspace);
      return workspace;
    },

    async listNodes(workspaceId) {
      const rows = (await db('gx_nodes')
        .where({ workspace_id: workspaceId })
        .orderBy([{ column: 'position' }, { column: 'id' }])) as NodeRow[];
      return rows.map(toNode);
    },
    getNode: nodeById,
    async createNode(input: NewNode) {
      const id = newId();
      let position = input.position;
      if (position === undefined) {
        const siblings = db('gx_nodes').where({ workspace_id: input.workspaceId });
        if (input.parentId === null) siblings.whereNull('parent_id');
        else siblings.where({ parent_id: input.parentId });
        const max = (await siblings.max('position as max').first())?.max;
        position = max === null || max === undefined ? 0 : Number(max) + 1;
      }
      await db('gx_nodes').insert({
        id,
        workspace_id: input.workspaceId,
        parent_id: input.parentId,
        kind: input.kind,
        name: input.name,
        position,
        version: 1,
        updated_at: now(),
        request: input.kind === 'request' && input.request ? JSON.stringify(input.request) : null,
      });
      return (await nodeById(id))!;
    },
    async updateNode(id: string, version: number, changes: NodeChanges) {
      const set: Record<string, unknown> = { version: db.raw('version + 1'), updated_at: now() };
      if (changes.name !== undefined) set.name = changes.name;
      if (changes.parentId !== undefined) set.parent_id = changes.parentId;
      if (changes.position !== undefined) set.position = changes.position;
      if (changes.request !== undefined) {
        // Only a request holds `request` (the handler checks it too).
        set.request = db.raw("CASE WHEN kind = 'request' THEN ? ELSE request END", [JSON.stringify(changes.request)]);
      }
      const count = await db('gx_nodes').where({ id, version }).update(set);
      if (!count) throw new StoreConflictError(await nodeById(id));
      return (await nodeById(id))!;
    },
    async removeNode(id, version) {
      await db.transaction(async (trx: Knex) => {
        const node = (await trx('gx_nodes').where({ id }).first()) as NodeRow | undefined;
        if (!node || Number(node.version) !== version) throw new StoreConflictError(node ? toNode(node) : null);
        const pairs = (await trx('gx_nodes').where({ workspace_id: node.workspace_id }).select('id', 'parent_id')) as {
          id: string;
          parent_id: string | null;
        }[];
        const ids = subtreeIds(
          pairs.map(p => [p.id, p.parent_id]),
          id,
        );
        // Re-check the version inside the delete, so a save between the read and here wins.
        const count = await trx('gx_nodes').where({ id, version }).del();
        if (!count) throw new StoreConflictError(await nodeById(id));
        await trx('gx_nodes').whereIn('id', ids).del();
      });
    },

    async listEnvironments(workspaceId) {
      const rows = (await db('gx_environments')
        .where({ workspace_id: workspaceId })
        .orderBy([{ column: 'name' }, { column: 'id' }])) as EnvironmentRow[];
      return rows.map(toEnvironment);
    },
    getEnvironment: environmentById,
    async createEnvironment(input: NewEnvironment) {
      const id = newId();
      await db('gx_environments').insert({
        id,
        workspace_id: input.workspaceId,
        name: input.name,
        variables: JSON.stringify(input.variables),
        version: 1,
        updated_at: now(),
      });
      return (await environmentById(id))!;
    },
    async updateEnvironment(id: string, version: number, changes: EnvironmentChanges) {
      const set: Record<string, unknown> = { version: db.raw('version + 1'), updated_at: now() };
      if (changes.name !== undefined) set.name = changes.name;
      if (changes.variables !== undefined) set.variables = JSON.stringify(changes.variables);
      const count = await db('gx_environments').where({ id, version }).update(set);
      if (!count) throw new StoreConflictError(await environmentById(id));
      return (await environmentById(id))!;
    },
    async removeEnvironment(id, version) {
      const count = await db('gx_environments').where({ id, version }).del();
      if (!count) throw new StoreConflictError(await environmentById(id));
    },

    async close() {
      await db.destroy();
    },
  };
}
