<!-- Sidebar panel. Upper section "API": tree of collections, folders and saved requests (COL-03). Lower section:
     environments (EnvironmentSection, COL-04), resizable and collapsible. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue-demi';
import {
  ExplorerDialog,
  ExplorerTree,
  PlusIcon,
  UnStyledButton,
  type ExplorerPluginApi,
} from 'vue-graphql-explorer/plugin';
import { siblingsOf } from '../drag';
import { stateFor } from '../state';
import { useTreeDrag } from '../tree-drag';
import EnvironmentSection from './EnvironmentSection.vue';
import ImportDialog from './ImportDialog.vue';

interface Props {
  api: ExplorerPluginApi;
}
const props = defineProps<Props>();

const state = stateFor(props.api);
// Top-level bindings, so the template unwraps the refs.
const { nodes, tree, visibleExpanded, selected, loading, error, search, containers, byId } = state;

// ── Drag and drop (COL-08) ───────────────────────────────────────────────────
const treeBox = ref<HTMLElement | null>(null);
/** Ids of the rows ExplorerTree renders, in its order (open groups only). */
const rowIds = computed(() => {
  const open = new Set(visibleExpanded.value);
  const out: string[] = [];
  const walk = (entries: typeof tree.value) => {
    for (const entry of entries) {
      out.push(entry.id);
      if (entry.children && open.has(entry.id)) walk(entry.children);
    }
  };
  walk(tree.value);
  return out;
});
const dragView = useTreeDrag(treeBox, rowIds, state).view;

function onSearch(event: Event) {
  search.value = (event.target as HTMLInputElement).value;
}

// ── Row menu ─────────────────────────────────────────────────────────────────
const menu = ref<{ id: string; top: number; left: number } | null>(null);
const menuNode = computed(() => (menu.value ? (byId.value.get(menu.value.id) ?? null) : null));

function openMenu(id: string, event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
  menu.value = { id, top: rect.bottom + 2, left: Math.max(4, rect.right - 160) };
  nextTick(() => document.querySelector<HTMLElement>('.gx-menu button')?.focus());
}
function closeMenu() {
  menu.value = null;
}
function onDocumentMouseDown(event: MouseEvent) {
  if (menu.value && !(event.target as HTMLElement).closest?.('.gx-menu')) closeMenu();
}
function onMenuKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') closeMenu();
}
onMounted(() => document.addEventListener('mousedown', onDocumentMouseDown));
onBeforeUnmount(() => document.removeEventListener('mousedown', onDocumentMouseDown));

// ── Name dialog: new collection, new folder, rename ─────────────────────────
const nameDialog = ref<{ mode: 'collection' | 'folder' | 'rename'; id: string | null; title: string } | null>(null);
const nameValue = ref('');

function openNewCollection() {
  nameDialog.value = { mode: 'collection', id: null, title: 'New collection' };
  nameValue.value = '';
}
function openNewFolder(parentId: string) {
  closeMenu();
  nameDialog.value = { mode: 'folder', id: parentId, title: 'New folder' };
  nameValue.value = '';
}
function openRename(id: string) {
  closeMenu();
  nameDialog.value = { mode: 'rename', id, title: 'Rename' };
  nameValue.value = byId.value.get(id)?.name ?? '';
}
async function confirmName() {
  const dialog = nameDialog.value;
  const name = nameValue.value.trim();
  if (!dialog || !name) return;
  nameDialog.value = null;
  if (dialog.mode === 'rename') await state.rename(dialog.id!, name);
  else await state.createContainer(dialog.mode, name, dialog.mode === 'folder' ? dialog.id : null);
}

// ── Delete ───────────────────────────────────────────────────────────────────
const deleteId = ref<string | null>(null);
const deleteNode = computed(() => (deleteId.value ? (byId.value.get(deleteId.value) ?? null) : null));
const deleteCount = computed(() => (deleteId.value ? state.subtree(deleteId.value).length - 1 : 0));
function openDelete(id: string) {
  closeMenu();
  deleteId.value = id;
}
async function confirmDelete() {
  const id = deleteId.value;
  deleteId.value = null;
  if (id) await state.remove(id);
}

// ── Move ─────────────────────────────────────────────────────────────────────
const moveId = ref<string | null>(null);
const moveTarget = ref('');
const moveTargets = computed(() => {
  if (!moveId.value) return [];
  const blocked = new Set(state.subtree(moveId.value));
  const current = byId.value.get(moveId.value)?.parentId;
  return containers.value.filter(c => !blocked.has(c.id) && c.id !== current);
});
function openMove(id: string) {
  closeMenu();
  moveId.value = id;
  moveTarget.value = '';
  nextTick(() => (moveTarget.value = moveTargets.value[0]?.id ?? ''));
}
async function confirmMove() {
  const id = moveId.value;
  moveId.value = null;
  if (id && moveTarget.value) await state.move(id, moveTarget.value);
}

/** Move up / Move down in the row menu: the keyboard way to reorder. */
function canMove(id: string, delta: -1 | 1) {
  const node = byId.value.get(id);
  if (!node) return false;
  const siblings = siblingsOf(nodes.value, node.parentId);
  const index = siblings.findIndex(n => n.id === id) + delta;
  return index >= 0 && index < siblings.length;
}
async function moveItem(id: string, delta: -1 | 1) {
  closeMenu();
  await state.moveBy(id, delta);
}

async function duplicateItem(id: string) {
  closeMenu();
  await state.duplicate(id);
}

// ── Import and export (COL-07) ───────────────────────────────────────────────
const importOpen = ref(false);
const environmentList = state.environments.list;

/** Saves an export file through a download link. */
function download(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function exportAll() {
  const file = state.exportFile();
  download(file.fileName, file.text);
  props.api.ui.notify(`Exported to ${file.fileName}. Secret values and credential headers are not in the file.`);
}

function exportCollection(id: string) {
  closeMenu();
  const file = state.exportFile(id);
  download(file.fileName, file.text);
  props.api.ui.notify(`Exported to ${file.fileName}. Credential headers are not in the file.`);
}

const indent = (depth: number) => '  '.repeat(depth);
</script>

<template>
  <div class="gx-collections">
    <section class="gx-api" aria-label="API">
      <header class="gx-collections-header">
        <strong>API</strong>
        <span class="gx-header-actions">
          <UnStyledButton
            type="button"
            class="gx-icon-button"
            title="Import (Postman, Insomnia, collections export)"
            aria-label="Import"
            @click="importOpen = true"
          >
            <!-- Arrow into a tray; same stroke style as the plugin's other icons. -->
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
              <path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5M4 15.5v4h16v-4" />
            </svg>
          </UnStyledButton>
          <UnStyledButton
            v-if="nodes.length || environmentList.length"
            type="button"
            class="gx-icon-button"
            title="Export all collections and environments"
            aria-label="Export all"
            @click="exportAll"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
              <path d="M12 14.5v-11M7.5 8 12 3.5 16.5 8M4 15.5v4h16v-4" />
            </svg>
          </UnStyledButton>
          <UnStyledButton
            type="button"
            class="gx-icon-button"
            title="New collection"
            aria-label="New collection"
            @click="openNewCollection"
          >
            <PlusIcon aria-hidden="true" />
          </UnStyledButton>
        </span>
      </header>

      <div class="gx-collections-body">
        <input
          v-if="nodes.length"
          class="gx-search"
          type="search"
          placeholder="Search by name"
          aria-label="Search collections"
          :value="search"
          @input="onSearch"
        />
        <p v-if="error" class="gx-error" role="alert">{{ error }}</p>
        <p v-if="loading && !nodes.length" class="gx-empty">Loading…</p>
        <p v-else-if="!nodes.length" class="gx-empty">
          No collections yet. Press Ctrl+S in a tab to save its request, create a collection with +, or import a Postman
          or Insomnia file.
        </p>
        <p v-else-if="!tree.length" class="gx-empty">Nothing matches.</p>
        <div v-else ref="treeBox" class="gx-tree-box">
          <ExplorerTree
            :items="tree"
            :expanded="visibleExpanded"
            :selected="selected"
            label="Collections"
            @toggle="state.toggle"
            @select="state.open"
          >
            <template #actions="{ item }">
              <UnStyledButton
                type="button"
                class="gx-icon-button gx-more"
                title="More actions"
                :aria-label="'Actions for ' + item.label"
                aria-haspopup="menu"
                @click="openMenu(item.id, $event)"
              >
                ⋯
              </UnStyledButton>
            </template>
          </ExplorerTree>
          <div
            v-if="dragView.indicator"
            class="gx-drop"
            :class="'gx-drop-' + dragView.indicator.zone"
            :style="{
              top: dragView.indicator.top + 'px',
              height: dragView.indicator.height + 'px',
              left: dragView.indicator.left + 'px',
            }"
            aria-hidden="true"
          />
        </div>
      </div>
    </section>

    <EnvironmentSection :api="api" />

    <div
      v-if="dragView.dragId"
      class="gx-drag-label"
      :style="{ top: dragView.y + 12 + 'px', left: dragView.x + 12 + 'px' }"
      aria-hidden="true"
    >
      {{ dragView.dragLabel }}
    </div>

    <ImportDialog :api="api" :open="importOpen" @close="importOpen = false" />

    <ul
      v-if="menu && menuNode"
      class="gx-menu"
      role="menu"
      :style="{ top: menu.top + 'px', left: menu.left + 'px' }"
      @keydown="onMenuKeyDown"
    >
      <li v-if="menuNode.kind !== 'request'" role="none">
        <button type="button" role="menuitem" @click="openNewFolder(menuNode.id)">New folder</button>
      </li>
      <li role="none">
        <button type="button" role="menuitem" @click="openRename(menuNode.id)">Rename</button>
      </li>
      <li role="none">
        <button type="button" role="menuitem" @click="duplicateItem(menuNode.id)">Duplicate</button>
      </li>
      <li v-if="menuNode.kind !== 'collection'" role="none">
        <button type="button" role="menuitem" @click="openMove(menuNode.id)">Move to…</button>
      </li>
      <li v-if="canMove(menuNode.id, -1)" role="none">
        <button type="button" role="menuitem" @click="moveItem(menuNode.id, -1)">Move up</button>
      </li>
      <li v-if="canMove(menuNode.id, 1)" role="none">
        <button type="button" role="menuitem" @click="moveItem(menuNode.id, 1)">Move down</button>
      </li>
      <li v-if="menuNode.kind === 'collection'" role="none">
        <button type="button" role="menuitem" @click="exportCollection(menuNode.id)">Export</button>
      </li>
      <li role="none">
        <button type="button" role="menuitem" class="gx-danger" @click="openDelete(menuNode.id)">Delete</button>
      </li>
    </ul>

    <ExplorerDialog :open="!!nameDialog" :title="nameDialog ? nameDialog.title : ''" @close="nameDialog = null">
      <label class="gx-field">
        <span>Name</span>
        <input v-model="nameValue" type="text" class="gx-input" @keydown.enter.prevent="confirmName" />
      </label>
      <template #actions>
        <button type="button" @click="nameDialog = null">Cancel</button>
        <button type="button" :disabled="!nameValue.trim()" @click="confirmName">Save</button>
      </template>
    </ExplorerDialog>

    <ExplorerDialog :open="!!deleteNode" title="Delete" @close="deleteId = null">
      <p v-if="deleteNode" class="gx-text">
        Delete "{{ deleteNode.name }}"
        <template v-if="deleteCount">
          and the {{ deleteCount }} {{ deleteCount === 1 ? 'item' : 'items' }} in it
        </template>
        ? This cannot be undone.
      </p>
      <template #actions>
        <button type="button" @click="deleteId = null">Cancel</button>
        <button type="button" class="gx-danger" @click="confirmDelete">Delete</button>
      </template>
    </ExplorerDialog>

    <ExplorerDialog :open="!!moveId" title="Move to" @close="moveId = null">
      <p v-if="!moveTargets.length" class="gx-text">There is no other collection or folder to move it to.</p>
      <label v-else class="gx-field">
        <span>Collection or folder</span>
        <select v-model="moveTarget" class="gx-input">
          <option v-for="c in moveTargets" :key="c.id" :value="c.id">{{ indent(c.depth) }}{{ c.path }}</option>
        </select>
      </label>
      <template #actions>
        <button type="button" @click="moveId = null">Cancel</button>
        <button type="button" :disabled="!moveTarget" @click="confirmMove">Move</button>
      </template>
    </ExplorerDialog>
  </div>
</template>

<style scoped>
.gx-collections {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.gx-api {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-height: 0;
}

.gx-collections-header {
  align-items: center;
  border-bottom: 1px solid hsla(var(--color-neutral), var(--alpha-background-heavy));
  display: flex;
  justify-content: space-between;
  padding: var(--px-8) var(--px-12);
}

.gx-tree-box {
  position: relative;
}

.gx-drop {
  pointer-events: none;
  position: absolute;
  right: 0;
}

.gx-drop-before,
.gx-drop-after {
  border-top: 2px solid hsl(var(--color-primary));
  margin-top: -1px;
}

.gx-drop-inside {
  border: 1px solid hsl(var(--color-primary));
  border-radius: var(--border-radius-4);
}

.gx-drag-label {
  background: hsl(var(--color-base));
  border: 1px solid hsla(var(--color-neutral), var(--alpha-background-heavy));
  border-radius: var(--border-radius-4);
  box-shadow: var(--popover-box-shadow, 0 2px 8px rgba(0, 0, 0, 0.15));
  font-size: var(--font-size-hint);
  max-width: 240px;
  overflow: hidden;
  padding: var(--px-2, 2px) var(--px-8);
  pointer-events: none;
  position: fixed;
  text-overflow: ellipsis;
  white-space: nowrap;
  z-index: 40;
}

.gx-collections-body {
  flex: 1;
  overflow-y: auto;
  padding: var(--px-8);
}

.gx-icon-button {
  align-items: center;
  border-radius: var(--border-radius-4);
  color: hsla(var(--color-neutral), var(--alpha-secondary));
  display: inline-flex;
  height: 24px;
  justify-content: center;
  width: 24px;
}

.gx-icon-button:hover {
  background: hsla(var(--color-neutral), var(--alpha-background-medium));
  color: hsl(var(--color-neutral));
}

.gx-header-actions {
  display: inline-flex;
  gap: var(--px-4);
}

.gx-icon-button :deep(svg) {
  height: 14px;
  width: 14px;
}

.gx-search {
  background: hsla(var(--color-neutral), var(--alpha-background-light));
  border: 1px solid transparent;
  border-radius: var(--border-radius-4);
  box-sizing: border-box;
  color: hsl(var(--color-neutral));
  font: inherit;
  margin-bottom: var(--px-8);
  padding: var(--px-4) var(--px-8);
  width: 100%;
}

.gx-search:focus {
  border-color: hsla(var(--color-neutral), var(--alpha-background-heavy));
  outline: none;
}

.gx-empty,
.gx-error {
  font-size: var(--font-size-hint);
  margin: var(--px-8) var(--px-4);
}

.gx-empty {
  color: hsla(var(--color-neutral), var(--alpha-secondary));
}

.gx-error {
  color: hsl(var(--color-error));
}

.gx-menu {
  background: hsl(var(--color-base));
  border: 1px solid hsla(var(--color-neutral), var(--alpha-background-heavy));
  border-radius: var(--border-radius-4);
  list-style: none;
  margin: 0;
  min-width: 160px;
  padding: var(--px-4);
  position: fixed;
  z-index: 30;
}

.gx-menu button {
  background: none;
  border: none;
  border-radius: var(--border-radius-4);
  color: hsl(var(--color-neutral));
  cursor: pointer;
  display: block;
  font: inherit;
  padding: var(--px-4) var(--px-8);
  text-align: left;
  width: 100%;
}

.gx-menu button:hover,
.gx-menu button:focus-visible {
  background: hsla(var(--color-neutral), var(--alpha-background-light));
  outline: none;
}

.gx-danger {
  color: hsl(var(--color-error)) !important;
}
</style>

<style>
/* While a tree row is dragged: no text selection, move cursor everywhere. */
body.gx-dragging,
body.gx-dragging * {
  cursor: grabbing !important;
  user-select: none !important;
}

/* Dialog content: the dialogs are portalled to <body>, outside this component's scope. */
.gx-field {
  display: flex;
  flex-direction: column;
  gap: var(--px-4);
  margin-bottom: var(--px-12);
}

.gx-field > span {
  font-size: var(--font-size-hint);
}

.gx-input {
  background: hsla(var(--color-neutral), var(--alpha-background-light));
  border: 1px solid hsla(var(--color-neutral), var(--alpha-background-heavy));
  border-radius: var(--border-radius-4);
  color: hsl(var(--color-neutral));
  font: inherit;
  padding: var(--px-6) var(--px-8);
}

.gx-text {
  margin: 0 0 var(--px-8);
}

.gx-note {
  font-size: var(--font-size-hint);
  margin: 0 0 var(--px-8);
  opacity: 0.8;
}
</style>
