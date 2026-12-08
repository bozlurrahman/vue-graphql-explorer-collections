// `createStore(url)`: picks the database driver by the URL scheme.
import type { CollectionStore } from './store';
import { createMongoStore } from './stores/mongo';
import { createSqlStore } from './stores/sql';
import { createSqliteStore } from './stores/sqlite';

export const DEFAULT_DATABASE_URL = 'sqlite:./graphql-explorer.db';

/**
 * Opens the store for a database URL:
 * - `sqlite:./file.db` (or `sqlite:/absolute/path.db`, `sqlite::memory:`), needs `better-sqlite3`. Default
 *   `sqlite:./graphql-explorer.db`.
 * - `postgres://user:password@host:5432/db` (or `postgresql:`), needs `knex` and `pg`.
 * - `mysql://user:password@host:3306/db` (MySQL 8 and MariaDB 10.5+; `mariadb:` works too), needs `knex` and
 *   `mysql2`.
 * - `mongodb://host:27017/db` (or `mongodb+srv:`), needs `mongodb`. The database name comes from the path.
 */
export async function createStore(url: string = DEFAULT_DATABASE_URL): Promise<CollectionStore> {
  const text = String(url ?? '').trim() || DEFAULT_DATABASE_URL;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1]?.toLowerCase();
  if (scheme === 'sqlite') {
    // `sqlite:file.db`, `sqlite:./file.db`, `sqlite:///abs/file.db` and `sqlite://./file.db` all mean a path.
    let path = text.slice('sqlite:'.length);
    if (path.startsWith('//')) path = path.slice(2);
    if (!path) throw new Error('[vue-graphql-explorer-collections] The sqlite: URL needs a file path or :memory:.');
    return createSqliteStore(path);
  }
  if (scheme === 'postgres' || scheme === 'postgresql') return createSqlStore('pg', text);
  if (scheme === 'mysql' || scheme === 'mariadb') {
    // mysql2 reads only mysql:// URLs.
    return createSqlStore('mysql2', scheme === 'mariadb' ? 'mysql:' + text.slice('mariadb:'.length) : text);
  }
  if (scheme === 'mongodb' || scheme === 'mongodb+srv') return createMongoStore(text);
  // The URL may hold a password: name only the scheme.
  throw new Error(
    `[vue-graphql-explorer-collections] Unknown database URL scheme "${scheme ?? ''}". Use sqlite:, postgres:, ` +
      `mysql: or mongodb:, for example ${DEFAULT_DATABASE_URL}.`,
  );
}
