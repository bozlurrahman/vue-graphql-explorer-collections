<!-- The dialog that saves a tab as a new request. Mounted as a header item (always rendered, shows nothing until it
     opens) so Ctrl+S works while the Collections panel is closed. The Save button itself is a toolbar item. -->
<script setup lang="ts">
import { ref, watch } from 'vue-demi';
import { ExplorerDialog, type ExplorerPluginApi } from 'vue-graphql-explorer/plugin';
import { defaultName, stateFor } from '../state';

interface Props {
  api: ExplorerPluginApi;
}
const props = defineProps<Props>();

const state = stateFor(props.api);
const { saveDialog, containers } = state;

const NEW = '__new__';
const tokenExample = '{{token}}';
const name = ref('');
const target = ref('');
const newCollection = ref('My collection');
const saving = ref(false);

watch(
  () => saveDialog.open,
  open => {
    if (!open) return;
    const tab = props.api.tabs.list.find(t => t.id === saveDialog.tabId);
    name.value = tab ? defaultName(tab) : 'New request';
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
        Credentials are not saved: credential headers (Authorization, tokens, cookies), and in REST requests URL
        parameters and form fields such as
        <code>api_key</code>
        . Use a placeholder such as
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
