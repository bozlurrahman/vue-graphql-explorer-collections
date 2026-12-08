<!-- The "Environments" editor dialog. Mounted as a header item (renders nothing until it opens); the Environment
     section of the Collections panel opens it. -->
<script setup lang="ts">
import { ref, watch } from 'vue-demi';
import { ExplorerDialog, type ExplorerPluginApi } from 'vue-graphql-explorer/plugin';
import { draftProblem, type EnvironmentDraft } from '../environments';
import { stateFor } from '../state';

interface Props {
  api: ExplorerPluginApi;
}
const props = defineProps<Props>();

const state = stateFor(props.api);
const env = state.environments;
const { sorted, editor } = env;

const NEW = '__new__';

interface Row {
  uid: number;
  key: string;
  value: string;
  secret: boolean;
}

let nextUid = 1;
const toRows = (draft: EnvironmentDraft): Row[] => draft.variables.map(v => ({ uid: nextUid++, ...v }));
const emptyRow = (): Row => ({ uid: nextUid++, key: '', value: '', secret: false });

/** Which environment the dialog shows: an id, or NEW. */
const editing = ref(NEW);
const name = ref('');
const rows = ref<Row[]>([]);
const problem = ref<string | null>(null);
const confirmDelete = ref(false);
const saving = ref(false);

function show(id: string) {
  const found = sorted.value.find(e => e.id === id);
  editing.value = found ? found.id : NEW;
  const draft = found ? env.draftOf(found) : { id: null, name: '', variables: [] };
  name.value = draft.name;
  rows.value = toRows(draft);
  if (!rows.value.length) rows.value.push(emptyRow());
  problem.value = null;
  confirmDelete.value = false;
}

watch(
  // Every request to open (a new object) shows its environment, also while the dialog is already open.
  () => editor.value,
  request => {
    if (request.open) show(request.selectId ?? env.activeId.value ?? sorted.value[0]?.id ?? NEW);
  },
);

function close() {
  editor.value = { open: false, selectId: null };
}

function onSelect(event: Event) {
  show((event.target as HTMLSelectElement).value);
}

function removeRow(uid: number) {
  rows.value = rows.value.filter(r => r.uid !== uid);
  if (!rows.value.length) rows.value.push(emptyRow());
}

function draft(): EnvironmentDraft {
  return {
    id: editing.value === NEW ? null : editing.value,
    name: name.value,
    variables: rows.value.map(r => ({ key: r.key, value: r.value, secret: r.secret })),
  };
}

async function save() {
  if (saving.value) return;
  const current = draft();
  problem.value = draftProblem(current);
  if (problem.value) return;
  saving.value = true;
  try {
    const saved = await env.save(current);
    if (!saved) return;
    // A new environment becomes the active one when none is active, so it works right away.
    if (current.id === null && !env.activeId.value) env.setActive(saved.id);
    props.api.ui.notify(`Saved environment "${saved.name}".`);
    show(saved.id);
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (editing.value === NEW) return;
  if (!confirmDelete.value) {
    confirmDelete.value = true;
    return;
  }
  const gone = sorted.value.find(e => e.id === editing.value)?.name;
  if (await env.remove(editing.value)) {
    props.api.ui.notify(`Deleted environment "${gone}".`);
    show(sorted.value[0]?.id ?? NEW);
  }
}

const placeholderExample = '{{name}}';
</script>

<template>
  <div class="gx-environment">
    <ExplorerDialog :open="editor.open" title="Environments" :width="620" @close="close">
      <label class="gx-field">
        <span>Environment</span>
        <select :value="editing" class="gx-input" @change="onSelect">
          <option v-for="e in sorted" :key="e.id" :value="e.id">{{ e.name }}</option>
          <option :value="NEW">New environment…</option>
        </select>
      </label>
      <label class="gx-field">
        <span>Name</span>
        <input v-model="name" type="text" class="gx-input" placeholder="Development" @keydown.enter.prevent="save" />
      </label>
      <table class="gx-variables">
        <thead>
          <tr>
            <th>Variable</th>
            <th>Value</th>
            <th>Secret</th>
            <th><span class="gx-hidden">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.uid">
            <td>
              <input v-model="row.key" type="text" class="gx-input" aria-label="Variable name" placeholder="token" />
            </td>
            <td>
              <input
                v-model="row.value"
                :type="row.secret ? 'password' : 'text'"
                class="gx-input"
                aria-label="Value"
                autocomplete="off"
              />
            </td>
            <td class="gx-center">
              <input v-model="row.secret" type="checkbox" aria-label="Secret" />
            </td>
            <td class="gx-center">
              <button type="button" class="gx-row-remove" aria-label="Remove variable" @click="removeRow(row.uid)">
                ×
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <button type="button" class="gx-add" @click="rows.push(emptyRow())">Add variable</button>
      <p class="gx-note">
        Use a variable as
        <code>{{ placeholderExample }}</code>
        in the variables and headers editors. Secret values stay in this browser and are never saved with the
        environment.
      </p>
      <p v-if="problem" class="gx-problem" role="alert">{{ problem }}</p>
      <template #actions>
        <button v-if="editing !== NEW" type="button" class="gx-danger-text" @click="remove">
          {{ confirmDelete ? 'Confirm delete' : 'Delete' }}
        </button>
        <button type="button" @click="close">Close</button>
        <button type="button" :disabled="saving" @click="save">Save</button>
      </template>
    </ExplorerDialog>
  </div>
</template>

<style>
/* Dialog content: portalled to <body>, outside this component's scope. */
.gx-variables {
  border-collapse: collapse;
  margin-bottom: var(--px-8);
  width: 100%;
}

.gx-variables th {
  font-size: var(--font-size-hint);
  font-weight: normal;
  opacity: 0.8;
  padding: 0 var(--px-4) var(--px-4);
  text-align: left;
}

.gx-variables td {
  padding: var(--px-2) var(--px-4);
}

.gx-variables .gx-input {
  box-sizing: border-box;
  width: 100%;
}

.gx-variables .gx-center {
  text-align: center;
  width: 1%;
}

.gx-row-remove,
.gx-add {
  background: none;
  border: 0;
  color: hsla(var(--color-neutral), var(--alpha-secondary));
  cursor: pointer;
  font: inherit;
}

.gx-row-remove:hover,
.gx-add:hover {
  color: hsl(var(--color-neutral));
}

.gx-add {
  margin-bottom: var(--px-12);
  padding: var(--px-4);
}

.gx-problem {
  color: hsl(var(--color-error));
  font-size: var(--font-size-hint);
  margin: 0 0 var(--px-8);
}

.gx-danger-text {
  color: hsl(var(--color-error)) !important;
  margin-right: auto;
}

.gx-hidden {
  clip: rect(0 0 0 0);
  height: 1px;
  overflow: hidden;
  position: absolute;
  width: 1px;
}
</style>
