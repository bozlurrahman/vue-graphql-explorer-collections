// State and actions of one collections plugin instance (one per explorer). The panel and the header item find it
// through their `api` prop (`stateFor(api)`). Uses only the public plugin API.
import { computed, reactive, ref, watch } from 'vue-demi';
import { stripCredentialHeaders, type ExplorerPluginApi, type PluginTab } from 'vue-graphql-explorer/plugin';
import type { CollectionNode, SavedRequest, Workspace } from '../shared/types';
import { ConflictError, type CollectionsAdapter } from './adapters/types';

/** What the plugin keeps in a tab's `meta`. */
export interface TabMeta {
  nodeId: string;
  workspaceId: string;
}

export interface TreeEntry {
  id: string;
  label: string;
  children?: TreeEntry[];
  hint?: string;
}

/** A collection or folder, for the target lists of the save and move dialogs. */
export interface Container {
  id: string;
  path: string;
  depth: number;
}

const states = new WeakMap<object, CollectionsState>();

export function stateFor(api: ExplorerPluginApi): CollectionsState {
  const state = states.get(api);
  if (!state) throw new Error('[vue-graphql-explorer-collections] the plugin is not set up for this explorer.');
  return state;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function tabMeta(tab: PluginTab | null | undefined): TabMeta | null {
  const meta = tab?.meta as Partial<TabMeta> | null | undefined;
  return meta && typeof meta.nodeId === 'string' ? (meta as TabMeta) : null;
}

/** The request a tab holds, as it would be saved (credential headers removed). */
export function requestFromTab(tab: PluginTab, description = ''): SavedRequest {
  return {
    query: tab.query,
    variables: tab.variables,
    headers: stripCredentialHeaders(tab.headers) ?? '',
    operationName: tab.operationName,
    description,
  };
}

/** True when the tab text differs from the saved request (operation name and description do not count). */
export function differs(tab: PluginTab, request: SavedRequest | undefined): boolean {
  if (!request) return false;
  const now = requestFromTab(tab);
  const norm = (s: string | null | undefined) => (s ?? '').trim();
  return (
    norm(now.query) !== norm(request.query) ||
    norm(now.variables) !== norm(request.variables) ||
    norm(now.headers) !== norm(request.headers)
  );
}

/** True when saving would drop headers (credential headers, or text that is not a JSON object). */
export function hasCredentials(tab: PluginTab): boolean {
  const text = tab.headers.trim();
  return !!text && (stripCredentialHeaders(text) ?? '') !== text;
}

const byPosition = (a: CollectionNode, b: CollectionNode) => a.position - b.position || a.name.localeCompare(b.name);

export function createCollectionsState(api: ExplorerPluginApi, adapter: CollectionsAdapter) {
  const workspaces = ref<Workspace[]>([]);
  const workspaceId = ref<string | null>(null);
  const nodes = ref<CollectionNode[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const search = ref('');
  const expanded = ref<string[]>(api.storage.get<string[]>('expanded') ?? []);
  const selected = ref<string | null>(null);
  /** The save dialog (header item) for a tab that has no saved request yet. */
  const saveDialog = reactive({ open: false, tabId: null as string | null, credentialsRemoved: false });

  const byId = computed(() => new Map(nodes.value.map(n => [n.id, n])));
  const childrenOf = computed(() => {
    const map = new Map<string | null, CollectionNode[]>();
    for (const n of nodes.value) {
      const list = map.get(n.parentId) ?? [];
      list.push(n);
      map.set(n.parentId, list);
    }
    for (const list of map.values()) list.sort(byPosition);
    return map;
  });

  /** Ids of the node and every node below it. */
  function subtree(id: string): string[] {
    const out = [id];
    for (let i = 0; i < out.length; i++) for (const c of childrenOf.value.get(out[i]!) ?? []) out.push(c.id);
    return out;
  }

  const tree = computed<TreeEntry[]>(() => {
    const term = search.value.trim().toLowerCase();
    const build = (parentId: string | null): TreeEntry[] =>
      (childrenOf.value.get(parentId) ?? []).flatMap(node => {
        const children = node.kind === 'request' ? undefined : build(node.id);
        const matches = !term || node.name.toLowerCase().includes(term);
        if (term && !matches && !children?.length) return [];
        return [{ id: node.id, label: node.name, ...(children ? { children } : {}) }];
      });
    return build(null);
  });

  /** While searching, every group is open so matches are visible. */
  const visibleExpanded = computed(() =>
    search.value.trim() ? nodes.value.filter(n => n.kind !== 'request').map(n => n.id) : expanded.value,
  );

  const containers = computed<Container[]>(() => {
    const out: Container[] = [];
    const walk = (parentId: string | null, prefix: string, depth: number) => {
      for (const n of childrenOf.value.get(parentId) ?? []) {
        if (n.kind === 'request') continue;
        const path = prefix ? `${prefix} / ${n.name}` : n.name;
        out.push({ id: n.id, path, depth });
        walk(n.id, path, depth + 1);
      }
    };
    walk(null, '', 0);
    return out;
  });

  function setExpanded(ids: string[]) {
    expanded.value = ids;
    api.storage.set('expanded', ids);
  }

  function toggle(id: string) {
    setExpanded(expanded.value.includes(id) ? expanded.value.filter(x => x !== id) : [...expanded.value, id]);
  }

  function reveal(id: string) {
    const open = new Set(expanded.value);
    for (let n = byId.value.get(id); n?.parentId; n = byId.value.get(n.parentId)) open.add(n.parentId);
    setExpanded([...open]);
  }

  async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    error.value = null;
    try {
      return await action();
    } catch (e) {
      if (e instanceof ConflictError) {
        // Someone else changed it: show the stored state. (Reload or overwrite choices come with the server, COL-05.)
        api.ui.notify(`${e.message} Showing the saved version.`, 'error');
        await load();
      } else {
        error.value = errorText(e);
        api.ui.notify(errorText(e), 'error');
      }
      return undefined;
    }
  }

  async function load() {
    loading.value = true;
    try {
      workspaces.value = await adapter.listWorkspaces();
      if (!workspaceId.value || !workspaces.value.some(w => w.id === workspaceId.value)) {
        workspaceId.value = workspaces.value[0]?.id ?? null;
      }
      nodes.value = workspaceId.value ? await adapter.listNodes(workspaceId.value) : [];
      error.value = null;
    } catch (e) {
      error.value = errorText(e);
    } finally {
      loading.value = false;
    }
  }

  function replace(node: CollectionNode) {
    const i = nodes.value.findIndex(n => n.id === node.id);
    nodes.value = i === -1 ? [...nodes.value, node] : nodes.value.map(n => (n.id === node.id ? node : n));
  }

  async function createContainer(kind: 'collection' | 'folder', name: string, parentId: string | null) {
    if (!workspaceId.value) return;
    const wid = workspaceId.value;
    const node = await run(() => adapter.createNode({ workspaceId: wid, parentId, kind, name: name.trim() }));
    if (node) {
      replace(node);
      if (parentId) reveal(node.id);
    }
    return node;
  }

  async function rename(id: string, name: string) {
    const node = byId.value.get(id);
    if (!node || !name.trim()) return;
    const updated = await run(() => adapter.updateNode(id, node.version, { name: name.trim() }));
    if (updated) replace(updated);
  }

  async function remove(id: string) {
    const node = byId.value.get(id);
    if (!node) return;
    const gone = new Set(subtree(id));
    const ok = await run(() => adapter.removeNode(id, node.version).then(() => true));
    if (ok) {
      nodes.value = nodes.value.filter(n => !gone.has(n.id));
      if (selected.value && gone.has(selected.value)) selected.value = null;
    }
  }

  async function duplicate(id: string) {
    const node = byId.value.get(id);
    if (!node) return;
    const wid = node.workspaceId;
    const copyTree = async (source: CollectionNode, parentId: string | null, name: string, position?: number) => {
      const created = await adapter.createNode({
        workspaceId: wid,
        parentId,
        kind: source.kind,
        name,
        position,
        request: source.request,
      });
      replace(created);
      for (const child of childrenOf.value.get(source.id) ?? []) await copyTree(child, created.id, child.name);
      return created;
    };
    const created = await run(() => copyTree(node, node.parentId, `${node.name} copy`));
    if (created) reveal(created.id);
  }

  /** Moves a node to the end of another collection or folder (`null`: top level, collections only). */
  async function move(id: string, parentId: string | null) {
    const node = byId.value.get(id);
    if (!node || node.parentId === parentId) return;
    if (parentId && subtree(id).includes(parentId)) return; // not into itself
    const siblings = childrenOf.value.get(parentId) ?? [];
    const position = Math.max(-1, ...siblings.map(n => n.position)) + 1;
    const updated = await run(() => adapter.updateNode(id, node.version, { parentId, position }));
    if (updated) {
      replace(updated);
      reveal(updated.id);
    }
  }

  /** Opens a saved request in a tab, or focuses the tab that already holds it. */
  function open(id: string) {
    const node = byId.value.get(id);
    if (!node || node.kind !== 'request' || !node.request) return;
    selected.value = id;
    const meta: TabMeta = { nodeId: node.id, workspaceId: node.workspaceId };
    api.tabs.open(
      {
        query: node.request.query,
        variables: node.request.variables,
        headers: node.request.headers,
        operationName: node.request.operationName,
      },
      { meta, focusExisting: tab => tabMeta(tab)?.nodeId === node.id },
    );
  }

  /** Ctrl+S: updates the active tab's saved request, or opens the save dialog. */
  async function requestSave() {
    const tab = api.tabs.active;
    if (!tab) return;
    const meta = tabMeta(tab);
    const node = meta ? byId.value.get(meta.nodeId) : undefined;
    if (node?.request) {
      const request = requestFromTab(tab, node.request.description);
      const updated = await run(() => adapter.updateNode(node.id, node.version, { request }));
      if (updated) {
        replace(updated);
        api.ui.notify(credentialNote(tab, `Saved "${updated.name}".`));
      }
      return;
    }
    saveDialog.tabId = tab.id;
    saveDialog.credentialsRemoved = hasCredentials(tab);
    saveDialog.open = true;
  }

  function credentialNote(tab: PluginTab, text: string) {
    return hasCredentials(tab) ? `${text} Credential headers were not saved.` : text;
  }

  /** Save dialog: saves the tab as a new request in `parentId` (or in a new collection named `newCollection`). */
  async function saveAs(tabId: string, name: string, parentId: string | null, newCollection?: string) {
    const tab = api.tabs.list.find(t => t.id === tabId);
    if (!tab || !workspaceId.value) return false;
    const wid = workspaceId.value;
    let target = parentId;
    if (!target) {
      const created = await createContainer('collection', newCollection?.trim() || 'My collection', null);
      if (!created) return false;
      target = created.id;
    }
    const parent = target;
    const node = await run(() =>
      adapter.createNode({ workspaceId: wid, parentId: parent, kind: 'request', name, request: requestFromTab(tab) }),
    );
    if (!node) return false;
    replace(node);
    reveal(node.id);
    selected.value = node.id;
    const meta: TabMeta = { nodeId: node.id, workspaceId: node.workspaceId };
    api.tabs.update(tab.id, { meta });
    api.ui.notify(credentialNote(tab, `Saved "${node.name}".`));
    return true;
  }

  /** Keeps the unsaved-changes dot on tabs in step with the saved requests. Returns a stop function. */
  function syncBadges() {
    return watch(
      () => [api.tabs.list, nodes.value] as const,
      ([tabs]) => {
        for (const tab of tabs) {
          const meta = tabMeta(tab);
          const node = meta ? byId.value.get(meta.nodeId) : undefined;
          const badge = node && differs(tab, node.request) ? '•' : null;
          if (tab.badge !== badge) api.tabs.setBadge(tab.id, badge);
        }
      },
      { immediate: true },
    );
  }

  const state = {
    api,
    workspaces,
    workspaceId,
    nodes,
    loading,
    error,
    search,
    expanded,
    visibleExpanded,
    selected,
    saveDialog,
    byId,
    tree,
    containers,
    subtree,
    toggle,
    load,
    createContainer,
    rename,
    remove,
    duplicate,
    move,
    open,
    requestSave,
    saveAs,
    syncBadges,
  };
  states.set(api, state);
  return state;
}

export type CollectionsState = ReturnType<typeof createCollectionsState>;
