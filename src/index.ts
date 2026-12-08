// Browser entry: `vue-graphql-explorer-collections` (Vue 2.7 and Vue 3 builds from this source).
export { createCollectionsPlugin } from './browser/plugin';
export type { CollectionsPluginOptions } from './browser/plugin';
export { createLocalAdapter } from './browser/adapters/local';
export { createHttpAdapter, type HttpAdapterOptions } from './browser/adapters/http';
export { ConflictError } from './browser/adapters/types';
export type {
  CollectionsAdapter,
  EnvironmentChanges,
  NewEnvironment,
  NewNode,
  NodeChanges,
} from './browser/adapters/types';
export type * from './shared/types';
