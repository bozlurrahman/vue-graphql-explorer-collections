// `createCollectionsPlugin`: the object a host passes in `<GraphqlExplorer :plugins>`.
// The shape follows core EXP-16 (`defineExplorerPlugin`). Until core 0.3.0-beta.1 is on npm the type is local;
// COL-03 replaces it with `ExplorerPlugin` from vue-graphql-explorer/plugin.
import CollectionsPanel from './components/CollectionsPanel.vue';

export type CollectionsPluginOptions =
  /** Shared collections through the server entry mounted at this URL (same origin or CORS). */
  | { url: string; storage?: never }
  /** One browser only, in the explorer's localStorage. For trying it out and for tests. */
  | { storage: 'local'; url?: never };

export interface CollectionsPluginDefinition {
  id: 'collections';
  title: string;
  icon: string;
  apiVersion: 1;
  panel: unknown;
  options: Readonly<CollectionsPluginOptions>;
}

// 24px folder outline, stroke uses the explorer's icon colour.
const icon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">' +
  '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.38l2 2h8.62A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>' +
  '</svg>';

export function createCollectionsPlugin(options: CollectionsPluginOptions): CollectionsPluginDefinition {
  const hasUrl = typeof options?.url === 'string' && options.url.trim() !== '';
  const isLocal = options?.storage === 'local';
  if (hasUrl === isLocal) {
    throw new TypeError(
      "[vue-graphql-explorer-collections] createCollectionsPlugin needs exactly one of `url` or `storage: 'local'`.",
    );
  }
  return {
    id: 'collections',
    title: 'Collections',
    icon,
    apiVersion: 1,
    panel: CollectionsPanel,
    options: Object.freeze(hasUrl ? { url: options.url!.trim() } : { storage: 'local' as const }),
  };
}
