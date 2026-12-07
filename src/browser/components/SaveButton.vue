<!-- Session header item: "Save" button (same as Ctrl+S) and the dialog that saves a tab as a new request. -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue-demi';
import { ExplorerDialog, type ExplorerPluginApi } from 'vue-graphql-explorer/plugin';
import { stateFor, tabMeta } from '../state';

interface Props {
  api: ExplorerPluginApi;
}
const props = defineProps<Props>();

const state = stateFor(props.api);
const { saveDialog, containers, byId } = state;

const NEW = '__new__';
const tokenExample = '{{token}}';
const name = ref('');
const target = ref('');
const newCollection = ref('My collection');
const saving = ref(false);

const savedName = computed(() => {
  const meta = tabMeta(props.api.tabs.active);
  return meta ? (byId.value.get(meta.nodeId)?.name ?? null) : null;
});
const label = computed(() => (savedName.value ? `Save "${savedName.value}" (Ctrl+S)` : 'Save request (Ctrl+S)'));

watch(
  () => saveDialog.open,
  open => {
    if (!open) return;
    const tab = props.api.tabs.list.find(t => t.id === saveDialog.tabId);
    name.value = tab?.title && tab.title !== '<untitled>' ? tab.title : 'New request';
    target.value = containers.value[0]?.id ?? NEW;
  },
);

function close() {
  saveDialog.open = false;
}

async function confirm() {
  if (!name.value.trim() || !saveDialog.tabId || saving.value) return;
  saving.value = true;
  try {
    const parentId = target.value === NEW ? null : target.value;
    const ok = await state.saveAs(saveDialog.tabId, name.value.trim(), parentId, newCollection.value);
    if (ok) close();
  } finally {
    saving.value = false;
  }
}

const indent = (depth: number) => '  '.repeat(depth);
</script>

<template>
  <div class="gx-save">
    <button type="button" class="gx-save-button" :title="label" :aria-label="label" @click="state.requestSave()">
      Save
    </button>
    <ExplorerDialog :open="saveDialog.open" title="Save request" @close="close">
      <label class="gx-field">
        <span>Name</span>
        <input v-model="name" type="text" class="gx-input" @keydown.enter.prevent="confirm" />
      </label>
      <label class="gx-field">
        <span>Save in</span>
        <select v-model="target" class="gx-input">
          <option v-for="c in containers" :key="c.id" :value="c.id">{{ indent(c.depth) }}{{ c.path }}</option>
          <option :value="NEW">New collection…</option>
        </select>
      </label>
      <label v-if="target === NEW" class="gx-field">
        <span>Collection name</span>
        <input v-model="newCollection" type="text" class="gx-input" @keydown.enter.prevent="confirm" />
      </label>
      <p v-if="saveDialog.credentialsRemoved" class="gx-note">
        Credential headers (Authorization, tokens, cookies) are not saved. Use a placeholder such as
        <code>{{ tokenExample }}</code>
        and keep the value in an environment.
      </p>
      <template #actions>
        <button type="button" @click="close">Cancel</button>
        <button type="button" :disabled="!name.trim() || saving" @click="confirm">Save</button>
      </template>
    </ExplorerDialog>
  </div>
</template>

<style scoped>
.gx-save-button {
  background: hsla(var(--color-neutral), var(--alpha-background-light));
  border: none;
  border-radius: var(--border-radius-4);
  color: hsl(var(--color-neutral));
  cursor: pointer;
  font: inherit;
  font-size: var(--font-size-hint);
  padding: var(--px-4) var(--px-12);
}

.gx-save-button:hover {
  background: hsla(var(--color-neutral), var(--alpha-background-medium));
}
</style>
