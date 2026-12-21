<!-- Post-response rules for one tab: after a response, store values from it in the active environment (for example
     the token a login mutation returns). Mounted as a header item, like the save dialog; opened by a toolbar button. -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue-demi';
import { ExplorerDialog, type ExplorerPluginApi } from 'vue-graphql-explorer/plugin';
import { parsePath } from '../../shared/response-path';
import type { ResponseCapture } from '../../shared/types';
import { stateFor, tabCaptures } from '../state';

interface Props {
  api: ExplorerPluginApi;
}
const props = defineProps<Props>();

const state = stateFor(props.api);
const { capturesDialog } = state;

interface Row extends ResponseCapture {
  uid: number;
}
let nextUid = 1;
const emptyRow = (): Row => ({ uid: nextUid++, variable: '', path: '', secret: true });

const rows = ref<Row[]>([]);
const problem = ref<string | null>(null);
const NAME = /^[A-Za-z0-9_.-]+$/;

/** REST rules read `{ status, headers, body }`; GraphQL rules read the result. */
const rest = computed(() => props.api.tabs.list.find(t => t.id === capturesDialog.tabId)?.kind === 'http');
const pathExample = computed(() => (rest.value ? 'body.token' : 'data.login.token'));

watch(
  () => capturesDialog.open,
  open => {
    if (!open) return;
    const tab = props.api.tabs.list.find(t => t.id === capturesDialog.tabId);
    rows.value = tabCaptures(tab).map(c => ({ uid: nextUid++, ...c }));
    if (!rows.value.length) rows.value.push(emptyRow());
    problem.value = null;
  },
);

function removeRow(uid: number) {
  rows.value = rows.value.filter(r => r.uid !== uid);
  if (!rows.value.length) rows.value.push(emptyRow());
}

function close() {
  capturesDialog.open = false;
}

function save() {
  const captures: ResponseCapture[] = [];
  const seen = new Set<string>();
  for (const r of rows.value) {
    const variable = r.variable.trim();
    const path = r.path.trim();
    if (!variable && !path) continue;
    if (!NAME.test(variable)) {
      problem.value = `"${variable}" is not a valid variable name: use letters, digits, "_", "-" and ".".`;
      return;
    }
    if (!parsePath(path)) {
      problem.value = rest.value
        ? `"${path}" is not a valid response path. Example: body.token, body.items[0].id or headers.x-request-id.`
        : `"${path}" is not a valid response path. Example: data.login.token or data.items[0].id.`;
      return;
    }
    if (seen.has(variable)) {
      problem.value = `"${variable}" is set twice.`;
      return;
    }
    seen.add(variable);
    captures.push({ variable, path, secret: r.secret });
  }
  if (capturesDialog.tabId) state.setCaptures(capturesDialog.tabId, captures);
  close();
}

const example = '{{token}}';
</script>

<template>
  <div class="gx-captures">
    <ExplorerDialog :open="capturesDialog.open" title="Post-response" :width="620" @close="close">
      <p v-if="rest" class="gx-note">
        After a response, store values from it in the active environment. A path starts at
        <code>body</code>
        (the response body, JSON or text),
        <code>headers</code>
        (names in lower case) or
        <code>status</code>
        . For a login that returns
        <code>{ "token": "..." }</code>
        , set
        <code>token</code>
        from
        <code>body.token</code>
        and use
        <code>{{ example }}</code>
        in the headers of other requests.
      </p>
      <p v-else class="gx-note">
        After a successful response, store values from it in the active environment. For a login mutation that returns
        <code>{ data: { login: { token } } }</code>
        , set
        <code>token</code>
        from
        <code>data.login.token</code>
        and use
        <code>{{ example }}</code>
        in the headers of other requests.
      </p>
      <table class="gx-variables">
        <thead>
          <tr>
            <th>Variable</th>
            <th>Response path</th>
            <th>Secret</th>
            <th><span class="gx-hidden">Remove</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.uid">
            <td>
              <input v-model="row.variable" type="text" class="gx-input" aria-label="Variable" placeholder="token" />
            </td>
            <td>
              <input
                v-model="row.path"
                type="text"
                class="gx-input"
                aria-label="Response path"
                :placeholder="pathExample"
              />
            </td>
            <td class="gx-center">
              <input v-model="row.secret" type="checkbox" aria-label="Secret" />
            </td>
            <td class="gx-center">
              <button type="button" class="gx-row-remove" aria-label="Remove rule" @click="removeRow(row.uid)">
                ×
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <button type="button" class="gx-add" @click="rows.push(emptyRow())">Add rule</button>
      <p class="gx-note">
        "Secret" applies when the variable is new: its value then stays in this browser. An existing variable keeps its
        own setting. The rules are saved with the request (Ctrl+S).
      </p>
      <p v-if="problem" class="gx-problem" role="alert">{{ problem }}</p>
      <template #actions>
        <button type="button" @click="close">Cancel</button>
        <button type="button" @click="save">Apply</button>
      </template>
    </ExplorerDialog>
  </div>
</template>
