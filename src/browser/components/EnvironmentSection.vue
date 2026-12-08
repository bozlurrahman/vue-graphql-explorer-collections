<!-- Lower section of the Collections panel: the environments. Its header bar works like the explorer's
     Variables/Headers bar: drag it to resize, drag it down to the bottom to collapse, the chevron toggles, a double
     click resets. Height and collapsed state are kept in the plugin's storage (`layout`). -->
<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue-demi';
import { PlusIcon, UnStyledButton, type ExplorerPluginApi } from 'vue-graphql-explorer/plugin';
import { stateFor } from '../state';

interface Props {
  api: ExplorerPluginApi;
}
const props = defineProps<Props>();

const env = stateFor(props.api).environments;
const { sorted, activeId } = env;

interface Layout {
  /** Share of the panel height, 0 to 1. */
  height: number;
  collapsed: boolean;
}
const LAYOUT = 'layout';
const DEFAULT_HEIGHT = 0.35;
/** Below this many pixels the section collapses while dragging. */
const COLLAPSE_BELOW = 60;
/** The API section above keeps at least this many pixels. */
const API_MIN = 100;

const stored = props.api.storage.get<Partial<Layout>>(LAYOUT);
const height = ref(
  typeof stored?.height === 'number' && stored.height > 0 && stored.height < 1 ? stored.height : DEFAULT_HEIGHT,
);
const collapsed = ref(stored?.collapsed === true);

function saveLayout() {
  props.api.storage.set(LAYOUT, { height: height.value, collapsed: collapsed.value });
}

const sectionStyle = computed(() =>
  collapsed.value ? { flex: '0 0 auto' } : { flex: `0 0 ${(height.value * 100).toFixed(2)}%` },
);

function toggle() {
  collapsed.value = !collapsed.value;
  saveLayout();
}

function reset() {
  height.value = DEFAULT_HEIGHT;
  collapsed.value = false;
  saveLayout();
}

const root = ref<HTMLElement | null>(null);
let stopDrag: (() => void) | null = null;

function onMouseDown(down: MouseEvent) {
  if (down.button !== 0 || (down.target as HTMLElement).closest?.('button')) return;
  const panel = root.value?.parentElement;
  const bar = root.value?.querySelector<HTMLElement>('.gx-env-bar');
  if (!panel || !bar) return;
  down.preventDefault();
  const offset = down.clientY - bar.getBoundingClientRect().top;
  let moved = false;
  // Height before the drag: a drag that ends collapsed keeps it, so the chevron opens the section at that size.
  const startHeight = height.value;

  const onMove = (move: MouseEvent) => {
    if (move.buttons === 0) return onUp();
    const box = panel.getBoundingClientRect();
    if (!box.height) return;
    moved = true;
    // The section reaches from the bar's top to the panel's bottom.
    const top = Math.max(box.top + API_MIN, move.clientY - offset);
    const size = box.bottom - top;
    if (size - bar.offsetHeight < COLLAPSE_BELOW) {
      collapsed.value = true;
    } else {
      collapsed.value = false;
      height.value = Math.min(0.95, size / box.height);
    }
  };
  const onUp = () => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    stopDrag = null;
    if (!moved) return;
    if (collapsed.value) height.value = startHeight;
    saveLayout();
  };
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
  stopDrag = onUp;
}

onBeforeUnmount(() => stopDrag?.());

const placeholderExample = '{{name}}';

function openEditor(id: string | null) {
  env.editor.value = { open: true, selectId: id ?? '__new__' };
}
</script>

<template>
  <section
    ref="root"
    class="gx-env"
    :class="{ 'gx-env-collapsed': collapsed }"
    :style="sectionStyle"
    aria-label="Environment"
  >
    <header class="gx-env-bar" @mousedown="onMouseDown" @dblclick="reset">
      <strong>Environment</strong>
      <UnStyledButton
        type="button"
        class="gx-icon-button"
        title="New environment"
        aria-label="New environment"
        @click="openEditor(null)"
      >
        <PlusIcon aria-hidden="true" />
      </UnStyledButton>
      <UnStyledButton
        type="button"
        class="gx-icon-button gx-env-toggle"
        :title="collapsed ? 'Show environments' : 'Hide environments'"
        :aria-label="collapsed ? 'Show environments' : 'Hide environments'"
        :aria-expanded="collapsed ? 'false' : 'true'"
        @click="toggle"
      >
        <svg v-if="collapsed" aria-hidden="true" viewBox="0 0 14 9" fill="none">
          <path d="M13 8L7 2L1 8" stroke="currentColor" stroke-width="1.5" />
        </svg>
        <svg v-else aria-hidden="true" viewBox="0 0 14 9" fill="none">
          <path d="M1 1L7 7L13 1" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </UnStyledButton>
    </header>

    <div v-if="!collapsed" class="gx-env-body">
      <p v-if="!sorted.length" class="gx-empty">
        No environments yet. Create one with + and use its variables as
        <code>{{ placeholderExample }}</code>
        in the variables and headers editors.
      </p>
      <ul v-else class="gx-env-list" aria-label="Environments">
        <li>
          <button
            type="button"
            class="gx-env-row"
            :class="{ 'gx-env-active': !activeId }"
            :aria-pressed="!activeId ? 'true' : 'false'"
            @click="env.setActive(null)"
          >
            <span class="gx-env-mark" aria-hidden="true">{{ !activeId ? '●' : '' }}</span>
            <span class="gx-env-name gx-env-none">No environment</span>
          </button>
        </li>
        <li v-for="e in sorted" :key="e.id">
          <button
            type="button"
            class="gx-env-row"
            :class="{ 'gx-env-active': activeId === e.id }"
            :aria-pressed="activeId === e.id ? 'true' : 'false'"
            @click="env.setActive(e.id)"
          >
            <span class="gx-env-mark" aria-hidden="true">{{ activeId === e.id ? '●' : '' }}</span>
            <span class="gx-env-name">{{ e.name }}</span>
            <span class="gx-env-count">{{ e.variables.length }}</span>
          </button>
          <UnStyledButton
            type="button"
            class="gx-icon-button gx-env-edit"
            title="Edit"
            :aria-label="'Edit ' + e.name"
            @click="openEditor(e.id)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
              <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
            </svg>
          </UnStyledButton>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.gx-env {
  border-top: 1px solid hsla(var(--color-neutral), var(--alpha-background-heavy));
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.gx-env-bar {
  align-items: center;
  cursor: row-resize;
  display: flex;
  gap: var(--px-4);
  padding: var(--px-8) var(--px-12);
  user-select: none;
}

.gx-env-bar strong {
  margin-right: auto;
}

.gx-env-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 var(--px-8) var(--px-8);
}

.gx-env-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.gx-env-list li {
  align-items: center;
  border-radius: var(--border-radius-4);
  display: flex;
}

.gx-env-list li:hover {
  background: hsla(var(--color-neutral), var(--alpha-background-light));
}

.gx-env-row {
  align-items: center;
  background: none;
  border: 0;
  color: hsla(var(--color-neutral), var(--alpha-secondary));
  cursor: pointer;
  display: flex;
  flex: 1;
  font: inherit;
  gap: var(--px-6);
  min-width: 0;
  padding: var(--px-4) var(--px-4);
  text-align: left;
}

.gx-env-row.gx-env-active {
  color: hsl(var(--color-neutral));
  font-weight: var(--font-weight-medium, 500);
}

.gx-env-mark {
  color: hsl(var(--color-primary));
  font-size: 10px;
  width: 10px;
}

.gx-env-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gx-env-none {
  font-style: italic;
}

.gx-env-count {
  font-size: var(--font-size-hint);
  margin-left: auto;
  opacity: 0.7;
}

.gx-env-edit {
  opacity: 0;
}

.gx-env-list li:hover .gx-env-edit,
.gx-env-edit:focus-visible {
  opacity: 1;
}

.gx-icon-button {
  align-items: center;
  border-radius: var(--border-radius-4);
  color: hsla(var(--color-neutral), var(--alpha-secondary));
  display: inline-flex;
  flex-shrink: 0;
  height: 24px;
  justify-content: center;
  width: 24px;
}

.gx-icon-button:hover {
  background: hsla(var(--color-neutral), var(--alpha-background-medium));
  color: hsl(var(--color-neutral));
}

.gx-icon-button :deep(svg),
.gx-icon-button svg {
  height: 14px;
  width: 14px;
}

.gx-env-toggle svg {
  height: 9px;
  width: 12px;
}

.gx-empty {
  color: hsla(var(--color-neutral), var(--alpha-secondary));
  font-size: var(--font-size-hint);
  margin: var(--px-4);
}
</style>
