// SQLite store on `better-sqlite3` (optional peer dependency). Tables start with `gx_`; they are created and
// migrated when the store opens. Migrations only add. A database written by a newer version refuses to open.
import type {
  CollectionNode,
  Environment,
  EnvironmentChanges,
  NewEnvironment,
  NewNode,
  NodeChanges,
  SavedRequest,
  Workspace,
} from '../../shared/types';
import { DEFAULT_WORKSPACE_NAME, StoreConflictError, newId, type CollectionStore } from '../store';

/** The part of a `better-sqlite3` Database this store uses. */
interface Db {
  exec(sql: string): unknown;
  prepare(sql: string): {
    run(...params: unknown[]): { changes: number };
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  };
  transaction<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R;
  pragma(source: string): unknown;
  close(): void;
}

/** Each entry moves the schema one version up. Never change an entry that was released: add a new one. */
const MIGRATIONS: string[] = [
  `CREATE TABLE gx_workspaces (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL
   );
   CREATE TABLE gx_nodes (
     id TEXT PRIMARY KEY,
     workspace_id TEXT NOT NULL REFERENCES gx_workspaces(id),
     parent_id TEXT,
     kind TEXT NOT NULL,
     name TEXT NOT NULL,
     position REAL NOT NULL,
     version INTEGER NOT NULL,
     updated_at TEXT NOT NULL,
     request TEXT
   );
   CREATE INDEX gx_nodes_tree ON gx_nodes (workspace_id, parent_id);
   CREATE TABLE gx_environments (
     id TEXT PRIMARY KEY,
     workspace_id TEXT NOT NULL REFERENCES gx_workspaces(id),
     name TEXT NOT NULL,
     variables TEXT NOT NULL,
     version INTEGER NOT NULL,
     updated_at TEXT NOT NULL
   );
   CREATE INDEX gx_environments_workspace ON gx_environments (workspace_id);`,
];

export const SQLITE_SCHEMA_VERSION = MIGRATIONS.length;

interface NodeRow {
  id: string;
  workspace_id: string;
  parent_id: string | null;
  kind: CollectionNode['kind'];
  name: string;
  position: number;
  version: number;
  updated_at: string;
  request: string | null;
}

interface EnvironmentRow {
  id: string;
  workspace_id: string;
  name: string;
  variables: string;
  version: number;
}

const toNode = (row: NodeRow): CollectionNode => ({
  id: row.id,
  workspaceId: row.workspace_id,
  parentId: row.parent_id,
  kind: row.kind,
  name: row.name,
  position: row.position,
  version: row.version,
  updatedAt: row.updated_at,
  ...(row.kind === 'request' && row.request ? { request: JSON.parse(row.request) as SavedRequest } : {}),
});

const toEnvironment = (row: EnvironmentRow): Environment => ({
  id: row.id,
  workspaceId: row.workspace_id,
  name: row.name,
  variables: JSON.parse(row.variables),
  version: row.version,
});

function migrate(db: Db) {
  db.exec('CREATE TABLE IF NOT EXISTS gx_schema (version INTEGER NOT NULL)');
  const row = db.prepare('SELECT version FROM gx_schema').get() as { version: number } | undefined;
  const current = row?.version ?? 0;
  if (current > MIGRATIONS.length) {
    throw new Error(
      `[vue-graphql-explorer-collections] The database schema is version ${current}, newer than this package ` +
        `knows (${MIGRATIONS.length}). Update vue-graphql-explorer-collections; downgrades are not supported.`,
    );
  }
  if (current === MIGRATIONS.length) return;
  db.transaction(() => {
    for (let v = current; v < MIGRATIONS.length; v++) db.exec(MIGRATIONS[v]!);
    if (current === 0) {
      db.prepare('INSERT INTO gx_schema (version) VALUES (?)').run(MIGRATIONS.length);
      db.prepare('INSERT INTO gx_workspaces (id, name) VALUES (?, ?)').run(newId(), DEFAULT_WORKSPACE_NAME);
    } else {
      db.prepare('UPDATE gx_schema SET version = ?').run(MIGRATIONS.length);
    }
  })();
}

/** Opens (and creates or migrates) the database. `filename` is a path or `:memory:`. */
export async function createSqliteStore(filename: string): Promise<CollectionStore> {
  let Database: new (filename: string) => Db;
  try {
    // A variable keeps bundlers from resolving the optional driver at build time.
    const name = 'better-sqlite3';
    Database = ((await import(/* @vite-ignore */ name)) as { default: new (filename: string) => Db }).default;
  } catch {
    throw new Error(
      '[vue-graphql-explorer-collections] The SQLite store needs the package `better-sqlite3`: npm install better-sqlite3',
    );
  }
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);

  const now = () => new Date().toISOString();
  const nodeById = (id: string) => {
    const row = db.prepare('SELECT * FROM gx_nodes WHERE id = ?').get(id) as NodeRow | undefined;
    return row ? toNode(row) : null;
  };
  const environmentById = (id: string) => {
    const row = db.prepare('SELECT * FROM gx_environments WHERE id = ?').get(id) as EnvironmentRow | undefined;
    return row ? toEnvironment(row) : null;
  };

  const removeNode = db.transaction((id: string, version: number) => {
    const found = db.prepare('SELECT version FROM gx_nodes WHERE id = ?').get(id) as { version: number } | undefined;
    if (!found || found.version !== version) throw new StoreConflictError(nodeById(id));
    db.prepare(
      `WITH RECURSIVE tree(id) AS (
         SELECT ? UNION ALL SELECT n.id FROM gx_nodes n JOIN tree t ON n.parent_id = t.id
       )
       DELETE FROM gx_nodes WHERE id IN (SELECT id FROM tree)`,
    ).run(id);
  });

  return {
    async listWorkspaces() {
      return db.prepare('SELECT id, name FROM gx_workspaces ORDER BY id').all() as Workspace[];
    },
    async getWorkspace(id) {
      return (db.prepare('SELECT id, name FROM gx_workspaces WHERE id = ?').get(id) as Workspace | undefined) ?? null;
    },
    async createWorkspace(name) {
      const workspace = { id: newId(), name };
      db.prepare('INSERT INTO gx_workspaces (id, name) VALUES (?, ?)').run(workspace.id, workspace.name);
      return workspace;
    },

    async listNodes(workspaceId) {
      const rows = db
        .prepare('SELECT * FROM gx_nodes WHERE workspace_id = ? ORDER BY position, id')
        .all(workspaceId) as NodeRow[];
      return rows.map(toNode);
    },
    async getNode(id) {
      return nodeById(id);
    },
    async createNode(input: NewNode) {
      const id = newId();
      const position =
        input.position ??
        (
          db
            .prepare(
              'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM gx_nodes WHERE workspace_id = ? AND parent_id IS ?',
            )
            .get(input.workspaceId, input.parentId) as { next: number }
        ).next;
      const request = input.kind === 'request' && input.request ? JSON.stringify(input.request) : null;
      db.prepare(
        `INSERT INTO gx_nodes (id, workspace_id, parent_id, kind, name, position, version, updated_at, request)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(id, input.workspaceId, input.parentId, input.kind, input.name, position, now(), request);
      return nodeById(id)!;
    },
    async updateNode(id: string, version: number, changes: NodeChanges) {
      const sets: string[] = [];
      const params: unknown[] = [];
      const set = (sql: string, value: unknown) => {
        sets.push(sql);
        params.push(value);
      };
      if (changes.name !== undefined) set('name = ?', changes.name);
      if (changes.parentId !== undefined) set('parent_id = ?', changes.parentId);
      if (changes.position !== undefined) set('position = ?', changes.position);
      if (changes.request !== undefined) {
        set("request = CASE WHEN kind = 'request' THEN ? ELSE request END", JSON.stringify(changes.request));
      }
      sets.push('version = version + 1', 'updated_at = ?');
      params.push(now());
      const result = db
        .prepare(`UPDATE gx_nodes SET ${sets.join(', ')} WHERE id = ? AND version = ?`)
        .run(...params, id, version);
      if (result.changes === 0) throw new StoreConflictError(nodeById(id));
      return nodeById(id)!;
    },
    async removeNode(id, version) {
      removeNode(id, version);
    },

    async listEnvironments(workspaceId) {
      const rows = db
        .prepare('SELECT * FROM gx_environments WHERE workspace_id = ? ORDER BY name, id')
        .all(workspaceId) as EnvironmentRow[];
      return rows.map(toEnvironment);
    },
    async getEnvironment(id) {
      return environmentById(id);
    },
    async createEnvironment(input: NewEnvironment) {
      const id = newId();
      db.prepare(
        `INSERT INTO gx_environments (id, workspace_id, name, variables, version, updated_at)
         VALUES (?, ?, ?, ?, 1, ?)`,
      ).run(id, input.workspaceId, input.name, JSON.stringify(input.variables), now());
      return environmentById(id)!;
    },
    async updateEnvironment(id: string, version: number, changes: EnvironmentChanges) {
      const sets: string[] = [];
      const params: unknown[] = [];
      const set = (sql: string, value: unknown) => {
        sets.push(sql);
        params.push(value);
      };
      if (changes.name !== undefined) set('name = ?', changes.name);
      if (changes.variables !== undefined) set('variables = ?', JSON.stringify(changes.variables));
      sets.push('version = version + 1', 'updated_at = ?');
      params.push(now());
      const result = db
        .prepare(`UPDATE gx_environments SET ${sets.join(', ')} WHERE id = ? AND version = ?`)
        .run(...params, id, version);
      if (result.changes === 0) throw new StoreConflictError(environmentById(id));
      return environmentById(id)!;
    },
    async removeEnvironment(id, version) {
      const result = db.prepare('DELETE FROM gx_environments WHERE id = ? AND version = ?').run(id, version);
      if (result.changes === 0) throw new StoreConflictError(environmentById(id));
    },

    async close() {
      db.close();
    },
  };
}
