// `createCollectionsPlugin`: the plugin a host passes in `<GraphqlExplorer :plugins>`.
import { defineExplorerPlugin, type ExplorerPlugin } from 'vue-graphql-explorer/plugin';
import CollectionsPanel from './components/CollectionsPanel.vue';
import CapturesDialog from './components/CapturesDialog.vue';
import ConflictDialog from './components/ConflictDialog.vue';
import EnvironmentDialog from './components/EnvironmentDialog.vue';
import SaveDialog from './components/SaveDialog.vue';
import { createHttpAdapter } from './adapters/http';
import { createLocalAdapter } from './adapters/local';
import type { CollectionsAdapter } from './adapters/types';
import { createCollectionsState } from './state';

export type CollectionsPluginOptions =
  /** Shared collections through the server entry mounted at this URL (same origin, or CORS). */
  | { url: string; storage?: never; adapter?: never }
  /** One browser only, in the explorer's localStorage. For trying it out and for tests. */
  | { storage: 'local'; url?: never; adapter?: never }
  /** The host's own storage. */
  | { adapter: CollectionsAdapter; url?: never; storage?: never };

// 24px bookmark outline (the explorer's own panels use folder and book icons); stroke uses the icon colour.
const icon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">' +
  '<path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4.5-6.5 4.5v-16a1 1 0 0 1 1-1z"/>' +
  '</svg>';

// Floppy disk, same stroke style as the explorer's toolbar icons.
const saveIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">' +
  '<path d="M5 3.5h11.5L20.5 7.5v12a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z"/>' +
  '<path d="M7.5 3.5v5h8v-5M7.5 20.5v-6.5h9v6.5"/>' +
  '</svg>';

// Arrow out of a document into a box: values from the response go into the environment.
const capturesIcon =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">' +
  '<path d="M14 3.5H6.5a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V8L14 3.5z"/>' +
  '<path d="M9 13h6M12.5 10.5 15 13l-2.5 2.5"/>' +
  '</svg>';

export function createCollectionsPlugin(options: CollectionsPluginOptions): ExplorerPlugin {
  const hasUrl = typeof options?.url === 'string' && options.url.trim() !== '';
  const isLocal = options?.storage === 'local';
  const hasAdapter = !!options?.adapter && typeof options.adapter === 'object';
  if (Number(hasUrl) + Number(isLocal) + Number(hasAdapter) !== 1) {
    throw new TypeError(
      "[vue-graphql-explorer-collections] createCollectionsPlugin needs exactly one of `url`, `storage: 'local'` or `adapter`.",
    );
  }

  return defineExplorerPlugin({
    id: 'collections',
    title: 'Collections',
    icon,
    apiVersion: 1,
    // REST tabs (core EXP-18): saved and imported REST requests always open.
    rest: true,
    panel: CollectionsPanel,
    setup(api) {
      const adapter = hasUrl
        ? createHttpAdapter({ url: options.url!, getHeaders: () => api.host.getHeaders() })
        : hasAdapter
          ? options.adapter!
          : createLocalAdapter(api.storage);
      const state = createCollectionsState(api, adapter);
      void state.load();
      api.ui.addHeaderItem(EnvironmentDialog);
      api.ui.addHeaderItem(SaveDialog);
      api.ui.addHeaderItem(CapturesDialog);
      api.ui.addHeaderItem(ConflictDialog);
      // `{{name}}` in variables and headers, from the active environment.
      api.requests.onBeforeRequest(request => {
        state.requestStarted();
        return state.environments.fillRequest(request);
      });
      // Post-response rules: store values from the response in the active environment.
      api.requests.onAfterResponse(response => void state.applyCaptures(response));
      // Save button after the Execute button, while the Collections panel is open. Ctrl+S works always.
      api.ui.addToolbarItem({
        id: 'save',
        title: 'Save request (Ctrl+S)',
        icon: saveIcon,
        run: () => void state.requestSave(),
        visible: () => api.ui.visiblePanel === 'collections',
      });
      api.ui.addToolbarItem({
        id: 'post-response',
        title: 'Post-response: store values in the environment',
        icon: capturesIcon,
        run: () => state.editCaptures(),
        visible: () => api.ui.visiblePanel === 'collections',
      });
      api.ui.addCommand({ id: 'save', title: 'Save request', keys: 'Ctrl+S', run: () => void state.requestSave() });
      return state.syncBadges();
    },
  });
}
