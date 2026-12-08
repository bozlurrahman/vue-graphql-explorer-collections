// `createStore(url)`: picks the database driver by the URL scheme.
import type { CollectionStore } from './store';
import { createSqliteStore } from './stores/sqlite';

export const DEFAULT_DATABASE_URL = 'sqlite:./graphql-explorer.db';

/**
 * Opens the store for a database URL:
 * - `sqlite:./file.db` (or `sqlite:/absolute/path.db`, `sqlite::memory:`), needs `better-sqlite3`. Default
 *   `sqlite:./graphql-explorer.db`.
 * - `postgres:`, `mysql:` (MariaDB too) and `mongodb:` come in a later release.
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
  if (scheme === 'postgres' || scheme === 'postgresql' || scheme === 'mysql' || scheme === 'mongodb') {
    throw new Error(
      `[vue-graphql-explorer-collections] The ${scheme}: store is not available yet. Use sqlite: for now.`,
    );
  }
  // The URL may hold a password: name only the scheme.
  throw new Error(
    `[vue-graphql-explorer-collections] Unknown database URL scheme "${scheme ?? ''}". Use sqlite:, for example ` +
      `${DEFAULT_DATABASE_URL}.`,
  );
}
