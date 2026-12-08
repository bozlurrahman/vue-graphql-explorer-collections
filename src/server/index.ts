// Node entry: `vue-graphql-explorer-collections/server`. No Vue, no DOM.
export type * from '../shared/types';
export {
  createCollectionsHandler,
  type CollectionsAction,
  type CollectionsHandler,
  type CollectionsHandlerOptions,
} from './handler';
export { createStore, DEFAULT_DATABASE_URL } from './create-store';
export { createSqliteStore } from './stores/sqlite';
export { createSqlStore, type SqlClient } from './stores/sql';
export { createMongoStore } from './stores/mongo';
export { StoreConflictError, type CollectionStore } from './store';
