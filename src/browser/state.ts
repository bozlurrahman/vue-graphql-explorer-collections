// State and actions of one collections plugin instance (one per explorer). The panel and the header item find it
// through their `api` prop (`stateFor(api)`). Uses only the public plugin API.
import { computed, reactive, ref, watch } from 'vue-demi';
import {
  isCredentialHeader,
  stripCredentialHeaders,
  type ExplorerPluginApi,
  type ExplorerResponse,
  type PluginTab,
} from 'vue-graphql-explorer/plugin';
import { buildExport, createTrees, exportFileName } from '../shared/export';
import { withoutHttpRequests, type ImportResult } from '../shared/import';
import { isPlaceholderOnly } from '../shared/placeholders';
import { readPath, restPath, restResponseRoot, valueText } from '../shared/response-path';
import { HTTP_BODY_TYPES, HTTP_METHODS, isHttpRequest, requestForStorage } from '../shared/requests';
import type {
  CollectionNode,
  FormField,
  GraphqlRequest,
  HttpRequest,
  ResponseCapture,
  SavedRequest,
  Workspace,
} from '../shared/types';
import { ConflictError, type CollectionsAdapter } from './adapters/types';
import { positionAt, siblingsOf } from './drag';
import { createEnvironments } from './environments';

/** What the plugin keeps in a tab's `meta`. */
export interface TabMeta {
  nodeId: string;
  workspaceId: string;
  captures?: ResponseCapture[];
}

/** The tab's post-response rules (kept in its `meta`, also before the tab is saved). */
export function tabCaptures(tab: PluginTab | null | undefined): ResponseCapture[] {
  const captures = (tab?.meta as { captures?: unknown } | null | undefined)?.captures;
  return Array.isArray(captures) ? (captures as ResponseCapture[]) : [];
}

/** Meta for a tab that holds `node`, keeping the tab's rules. */
function metaFor(node: CollectionNode, captures: ResponseCapture[]): TabMeta {
  return { nodeId: node.id, workspaceId: node.workspaceId, ...(captures.length ? { captures } : {}) };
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

/**
 * Header editor text as it may be saved: credential headers removed, except those whose value is only a
 * placeholder (`"Authorization": "Bearer {{token}}"`), which hold no secret. Text that is not a JSON object is
 * dropped, like the explorer does.
 */
export function headersToSave(text: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return '';
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '';
  const entries = Object.entries(parsed as Record<string, unknown>);
  const kept = entries.filter(([name, value]) => isPlaceholderOnly(value) && isCredentialHeader(name));
  if (!kept.length) return stripCredentialHeaders(text) ?? '';
  // Strip the rest, then put the placeholder credentials back in their place.
  const keep = new Set(kept.map(([name]) => name));
  const stripped = JSON.parse(stripCredentialHeaders(text) ?? '{}') as Record<string, unknown>;
  const out = Object.fromEntries(entries.filter(([name]) => keep.has(name) || name in stripped));
  return Object.keys(out).length === entries.length ? text : JSON.stringify(out, null, 2);
}

/** True for a REST tab (core EXP-18). */
export function isHttpTab(tab: PluginTab | null | undefined): boolean {
  return tab?.kind === 'http';
}

/** The REST request a tab holds, before credentials are removed. */
function rawHttpRequest(tab: PluginTab, description: string): HttpRequest {
  return {
    type: 'http',
    method: HTTP_METHODS.includes(tab.method as never) ? tab.method! : 'GET',
    url: tab.url ?? '',
    headers: tab.headers,
    bodyType: HTTP_BODY_TYPES.includes(tab.bodyType as never) ? tab.bodyType! : 'none',
    body: tab.body ?? tab.query,
    formFields: (tab.formFields ?? []).map(({ key, value, type, enabled }) => ({ key, value, type, enabled })),
    fileName: tab.fileName ?? '',
    description,
    ...(tabCaptures(tab).length ? { captures: tabCaptures(tab) } : {}),
  };
}

/**
 * The request a tab holds, as it would be saved: literal credentials removed (headers, and for REST also URL query
 * parameters and text form fields), placeholders kept. A file row keeps its key and the file's name only.
 */
export function requestFromTab(tab: PluginTab, description = ''): SavedRequest {
  if (isHttpTab(tab)) {
    const request = requestForStorage(rawHttpRequest(tab, description));
    return { ...request, headers: headersToSave(tab.headers) };
  }
  return {
    query: tab.query,
    variables: tab.variables,
    headers: headersToSave(tab.headers),
    operationName: tab.operationName,
    description,
    ...(tabCaptures(tab).length ? { captures: tabCaptures(tab) } : {}),
  };
}

const norm = (s: string | null | undefined) => (s ?? '').trim();

/** True when the tab differs from the saved request (operation name and description do not count). */
export function differs(tab: PluginTab, request: SavedRequest | undefined): boolean {
  if (!request) return false;
  const now = requestFromTab(tab);
  if (isHttpRequest(request) !== isHttpRequest(now)) return true;
  if (norm(now.headers) !== norm(request.headers)) return true;
  if (JSON.stringify(now.captures ?? []) !== JSON.stringify(request.captures ?? [])) return true;
  if (isHttpRequest(now) && isHttpRequest(request)) {
    const fields = (list: FormField[]) => JSON.stringify(list.map(f => [f.key, f.value, f.type, f.enabled]));
    return (
      now.method !== request.method ||
      norm(now.url) !== norm(request.url) ||
      now.bodyType !== request.bodyType ||
      norm(now.body) !== norm(request.body) ||
      fields(now.formFields) !== fields(request.formFields) ||
      (now.fileName ?? '') !== (request.fileName ?? '')
    );
  }
  const a = now as GraphqlRequest;
  const b = request as GraphqlRequest;
  return norm(a.query) !== norm(b.query) || norm(a.variables) !== norm(b.variables);
}

/** True when saving would drop something: credential headers, header text that is not JSON, or literal
 * credentials in a REST tab's URL or form fields. */
export function hasCredentials(tab: PluginTab): boolean {
  const text = tab.headers.trim();
  if (text && headersToSave(text) !== text) return true;
  if (!isHttpTab(tab)) return false;
  const raw = rawHttpRequest(tab, '');
  const stored = requestForStorage({ ...raw, headers: '' });
  return stored.url !== raw.url || stored.formFields.length !== raw.formFields.length;
}

/**
 * The name the save dialog suggests. REST: method and URL path, without the query string (it may hold a key, and
 * names are stored as typed).
 */
export function defaultName(tab: PluginTab): string {
  if (isHttpTab(tab)) {
    const path = (tab.url ?? '')
      .trim()
      .replace(/[?#].*$/, '')
      .replace(/^https?:\/\/[^/]+/i, '');
    return path ? `${tab.method ?? 'GET'} ${path}`.slice(0, 200) : 'New request';
  }
  return tab.title && tab.title !== '<untitled>' ? tab.title : 'New request';
}

/** Tab values that show a saved request (either kind). */
function tabValues(request: SavedRequest) {
  if (isHttpRequest(request)) {
    return {
      kind: 'http' as const,
      method: request.method,
      url: request.url,
      headers: request.headers,
      bodyType: request.bodyType,
      body: request.body,
      formFields: request.formFields.map(f => ({ ...f })),
      fileName: request.fileName || null,
    };
  }
  return {
    kind: 'graphql' as const,
    query: request.query,
    variables: request.variables,
    headers: request.headers,
    operationName: request.operationName,
  };
}

/** Files are never saved: after opening, file rows and a binary body need the file again. */
function filesToChoose(request: SavedRequest): string[] {
  if (!isHttpRequest(request)) return [];
  const rows =
    request.bodyType === 'form-data'
      ? request.formFields.filter(f => f.type === 'file' && f.enabled).map(f => f.key || 'file')
      : [];
  return request.bodyType === 'binary' ? ['the body', ...rows] : rows;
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
  /**
   * Ctrl+S on a request that someone else changed (`current`) or deleted (`current` null) since this browser loaded
   * it. The conflict dialog offers overwrite or the saved version (deleted: save as a new request).
   */
  const conflict = reactive({ open: false, tabId: null as string | null, current: null as CollectionNode | null });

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
        // REST requests show their method after the name.
        const hint = node.request && isHttpRequest(node.request) ? node.request.method : undefined;
        return [{ id: node.id, label: node.name, ...(children ? { children } : {}), ...(hint ? { hint } : {}) }];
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
        // Someone else changed it: show the stored state. (Ctrl+S on a request opens the conflict dialog instead.)
        api.ui.notify(`${e.message} Showing the saved version.`, 'error');
        await load();
      } else {
        error.value = errorText(e);
        api.ui.notify(errorText(e), 'error');
      }
      return undefined;
    }
  }

  const environments = createEnvironments(api, adapter, workspaceId, run);

  async function load() {
    loading.value = true;
    try {
      workspaces.value = await adapter.listWorkspaces();
      if (!workspaceId.value || !workspaces.value.some(w => w.id === workspaceId.value)) {
        workspaceId.value = workspaces.value[0]?.id ?? null;
      }
      nodes.value = workspaceId.value ? await adapter.listNodes(workspaceId.value) : [];
      await environments.load();
      // The server lists only the workspaces `authorize` allows.
      error.value = workspaceId.value ? null : 'No collections workspace is open to you.';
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

  /**
   * Puts a node at `index` among the children of `parentId` (index counted without the node): drag and drop and
   * Move up / Move down. The caller checked the tree rules (`dropPlace`). When the positions around the new place
   * are too close, the siblings are numbered again first.
   */
  async function place(id: string, parentId: string | null, index: number) {
    const node = byId.value.get(id);
    if (!node) return;
    const siblings = siblingsOf(nodes.value, parentId, id);
    let position = positionAt(siblings, index);
    if (position === null) {
      const renumbered = await run(async () => {
        for (let i = 0; i < siblings.length; i++) {
          const sibling = siblings[i]!;
          const at = i < index ? i : i + 1;
          if (sibling.position !== at) replace(await adapter.updateNode(sibling.id, sibling.version, { position: at }));
        }
        return true;
      });
      if (!renumbered) return;
      position = index;
    }
    const changes: { position: number; parentId?: string | null } = { position };
    if (parentId !== node.parentId) changes.parentId = parentId;
    const updated = await run(() => adapter.updateNode(id, node.version, changes));
    if (updated) {
      replace(updated);
      reveal(updated.id);
    }
  }

  /** Moves a node one place up (-1) or down (1) among its siblings. */
  async function moveBy(id: string, delta: -1 | 1) {
    const node = byId.value.get(id);
    if (!node) return;
    const index = siblingsOf(nodes.value, node.parentId).findIndex(n => n.id === id) + delta;
    if (index < 0 || index >= siblingsOf(nodes.value, node.parentId).length) return;
    await place(id, node.parentId, index);
  }

  /** Opens a saved request in a tab, or focuses the tab that already holds it. */
  function open(id: string) {
    const node = byId.value.get(id);
    if (!node || node.kind !== 'request' || !node.request) return;
    selected.value = id;
    const request = node.request;
    const meta = metaFor(node, request.captures ?? []);
    const existing = api.tabs.list.some(tab => tabMeta(tab)?.nodeId === node.id);
    api.tabs.open(tabValues(request), { meta, focusExisting: tab => tabMeta(tab)?.nodeId === node.id });
    const files = filesToChoose(request);
    if (!existing && files.length) {
      api.ui.notify(`"${node.name}": choose the file for ${files.join(', ')} again. Files are never saved.`);
    }
  }

  /** Refuses a REST save to a server from before REST requests, which would drop the REST fields. */
  async function canSave(tab: PluginTab): Promise<boolean> {
    if (!isHttpTab(tab) || (await supportsHttp())) return true;
    api.ui.notify(
      'This collections server stores GraphQL requests only. Upgrade vue-graphql-explorer-collections on the server to save REST requests.',
      'error',
    );
    return false;
  }

  /** Ctrl+S: updates the active tab's saved request, or opens the save dialog. */
  async function requestSave() {
    const tab = api.tabs.active;
    if (!tab) return;
    const meta = tabMeta(tab);
    const node = meta ? byId.value.get(meta.nodeId) : undefined;
    if (!(await canSave(tab))) return;
    if (node?.request) {
      await saveInPlace(tab, node);
      return;
    }
    openSaveDialog(tab);
  }

  function openSaveDialog(tab: PluginTab) {
    saveDialog.tabId = tab.id;
    saveDialog.credentialsRemoved = hasCredentials(tab);
    saveDialog.open = true;
  }

  /** Updates `node` with the tab's request. A version conflict opens the conflict dialog. */
  async function saveInPlace(tab: PluginTab, node: CollectionNode) {
    const request = requestFromTab(tab, node.request?.description ?? '');
    error.value = null;
    try {
      const updated = await adapter.updateNode(node.id, node.version, { request });
      replace(updated);
      api.ui.notify(credentialNote(tab, `Saved "${updated.name}".`));
      return true;
    } catch (e) {
      if (e instanceof ConflictError) {
        const current = (e.current as CollectionNode | null) ?? null;
        if (current) replace(current);
        else nodes.value = nodes.value.filter(n => n.id !== node.id);
        conflict.tabId = tab.id;
        conflict.current = current;
        conflict.open = true;
      } else {
        error.value = errorText(e);
        api.ui.notify(errorText(e), 'error');
      }
      return false;
    }
  }

  /** Conflict dialog: `overwrite` saves this tab over the other change; `discard` loads the saved version into the
   * tab; `saveAsNew` (when it was deleted) opens the save dialog. */
  async function resolveConflict(choice: 'overwrite' | 'discard' | 'saveAsNew' | 'cancel') {
    const tab = api.tabs.list.find(t => t.id === conflict.tabId);
    const current = conflict.current;
    conflict.open = false;
    conflict.tabId = null;
    conflict.current = null;
    if (!tab || choice === 'cancel') return;
    if (choice === 'saveAsNew') {
      openSaveDialog(tab);
      return;
    }
    if (!current?.request) return;
    if (choice === 'overwrite') {
      await saveInPlace(tab, current);
      return;
    }
    const saved = current.request;
    api.tabs.update(tab.id, { ...tabValues(saved), meta: metaFor(current, saved.captures ?? []) });
  }

  function credentialNote(tab: PluginTab, text: string) {
    if (!hasCredentials(tab)) return text;
    return isHttpTab(tab) ? `${text} Credentials were not saved.` : `${text} Credential headers were not saved.`;
  }

  /** Save dialog: saves the tab as a new request in `parentId` (or in a new collection named `newCollection`). */
  async function saveAs(tabId: string, name: string, parentId: string | null, newCollection?: string) {
    const tab = api.tabs.list.find(t => t.id === tabId);
    if (!tab || !workspaceId.value) return false;
    if (!(await canSave(tab))) return false;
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
    api.tabs.update(tab.id, { meta: metaFor(node, tabCaptures(tab)) });
    api.ui.notify(credentialNote(tab, `Saved "${node.name}".`));
    return true;
  }

  /** The post-response dialog (header item), for one tab. */
  const capturesDialog = reactive({ open: false, tabId: null as string | null });

  function editCaptures() {
    const tab = api.tabs.active;
    if (!tab) return;
    capturesDialog.tabId = tab.id;
    capturesDialog.open = true;
  }

  /** Sets the tab's post-response rules. Saved with the request on the next save (the dot shows the change). */
  function setCaptures(tabId: string, captures: ResponseCapture[]) {
    const tab = api.tabs.list.find(t => t.id === tabId);
    if (!tab) return;
    const meta = { ...((tab.meta as object | null) ?? {}) } as Partial<TabMeta>;
    if (captures.length) meta.captures = captures.map(c => ({ ...c }));
    else delete meta.captures;
    api.tabs.update(tab.id, { meta: Object.keys(meta).length ? meta : null });
  }

  /** The tab whose request is running: post-response rules belong to it, even when another tab is active later. */
  let runningTabId: string | null = null;
  function requestStarted() {
    runningTabId = api.tabs.active?.id ?? null;
  }

  /** `requests.onAfterResponse`: stores the values the tab's rules point at in the active environment. */
  async function applyCaptures(response: ExplorerResponse) {
    const tab = api.tabs.list.find(t => t.id === runningTabId);
    const captures = tabCaptures(tab);
    if (!tab || !captures.length || response.error || response.result === undefined) return;
    const names = captures.map(c => `{{${c.variable}}}`).join(', ');
    const env = environments.active.value;
    if (!env) {
      api.ui.notify(
        `Post-response: no environment is selected, so ${names} ${captures.length > 1 ? 'were' : 'was'} not stored.`,
        'error',
      );
      return;
    }
    // REST rules read `{ status, headers, body }`; GraphQL rules read the result.
    const rest = response.kind === 'http';
    const root = rest ? restResponseRoot(response) : undefined;
    const entries: { key: string; value: string; secret: boolean }[] = [];
    const missing: string[] = [];
    for (const c of captures) {
      const found = rest ? readPath(root, restPath(c.path)) : readPath(response.result, c.path);
      if (found.found) entries.push({ key: c.variable, value: valueText(found.value), secret: c.secret });
      else missing.push(c.path);
    }
    if (entries.length && !(await environments.setValues(entries))) return;
    // Names only: values are never shown or logged.
    const stored = entries.map(e => `{{${e.key}}}`).join(', ');
    const text = [
      stored ? `Stored ${stored} in "${env.name}".` : '',
      missing.length ? `Not in the response: ${missing.join(', ')}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    api.ui.notify(text, missing.length ? 'error' : 'info');
  }

  /**
   * Applies a parsed import file: its collections are added at the top (nothing is merged or replaced), its
   * environments are added under free names. Secret values go to this browser only. Returns the counts, or
   * undefined when the collections could not be saved (the error was shown).
   */
  async function applyImport(result: ImportResult, { graphqlOnly = false } = {}) {
    if (!workspaceId.value) return undefined;
    const wid = workspaceId.value;
    const collections = graphqlOnly ? withoutHttpRequests(result.collections).collections : result.collections;
    const created = await run(() =>
      adapter.importNodes
        ? adapter.importNodes(wid, collections)
        : createTrees(
            wid,
            collections,
            input => adapter.createNode(input),
            (id, v) => adapter.removeNode(id, v),
          ),
    );
    if (created === undefined) return undefined;
    const ids = new Set(created.map(n => n.id));
    nodes.value = [...nodes.value.filter(n => !ids.has(n.id)), ...created];
    const tops = created.filter(n => n.parentId === null).map(n => n.id);
    if (tops.length) setExpanded([...new Set([...expanded.value, ...tops])]);

    const taken = new Set(environments.list.value.map(e => e.name));
    let environmentCount = 0;
    for (const env of result.environments) {
      const base = env.name.slice(0, 190);
      let name = env.name;
      for (let i = 2; taken.has(name); i++) name = `${base} ${i}`;
      taken.add(name);
      if (await environments.save({ id: null, name, variables: env.variables })) environmentCount++;
    }
    return {
      collections: tops.length,
      requests: created.filter(n => n.kind === 'request').length,
      environments: environmentCount,
    };
  }

  /**
   * True when the storage holds REST requests (`GET /info` lists `http`). False for a server from before REST
   * requests; also false when the server cannot be reached, so nothing is sent that it might drop.
   */
  async function supportsHttp(): Promise<boolean> {
    if (!adapter.features) return true;
    try {
      return (await adapter.features()).includes('http');
    } catch {
      return false;
    }
  }

  /** The export file for one collection (`rootId`), or for every collection and environment. */
  function exportFile(rootId?: string): { fileName: string; text: string } {
    const root = rootId ? byId.value.get(rootId) : undefined;
    const data = buildExport(nodes.value, root ? [] : environments.list.value, root ? [root.id] : undefined);
    const workspace = workspaces.value.find(w => w.id === workspaceId.value);
    return {
      fileName: exportFileName(root?.name ?? workspace?.name ?? 'collections'),
      text: JSON.stringify(data, null, 2) + '\n',
    };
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
    conflict,
    resolveConflict,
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
    place,
    moveBy,
    open,
    requestSave,
    saveAs,
    syncBadges,
    environments,
    capturesDialog,
    editCaptures,
    setCaptures,
    requestStarted,
    applyCaptures,
    applyImport,
    supportsHttp,
    exportFile,
  };
  states.set(api, state);
  return state;
}

export type CollectionsState = ReturnType<typeof createCollectionsState>;
