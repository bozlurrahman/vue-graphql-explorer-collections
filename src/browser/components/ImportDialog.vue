<!-- Import dialog (COL-07, COL-16, COL-18): pick or paste a Postman, Insomnia (v4, v5), HAR or own export file, see
     what it holds (GraphQL and REST requests) and what is left out, then add it. Nothing is saved before "Import". Values are
     never shown: only names and counts. A server that stores GraphQL requests only gets "Import GraphQL requests
     only", with the REST requests listed as left out. -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue-demi';
import { ExplorerDialog, type ExplorerPluginApi } from 'vue-graphql-explorer/plugin';
import {
  countByKind,
  parseImportAsync,
  withoutHttpRequests,
  type ImportFormat,
  type ImportResult,
} from '../../shared/import';
import { errorText, stateFor } from '../state';

interface Props {
  api: ExplorerPluginApi;
  open: boolean;
}
const props = defineProps<Props>();
const emit = defineEmits<{ (e: 'close'): void }>();

const state = stateFor(props.api);

const text = ref('');
const fileName = ref('');
const importing = ref(false);
/** The picked file could not be read (moved or deleted after picking, no permission). */
const readError = ref('');
const fileInput = ref<HTMLInputElement | null>(null);
/** False when the storage holds GraphQL requests only (a server from before REST requests). */
const httpSupported = ref(true);

watch(
  () => props.open,
  open => {
    if (!open) return;
    httpSupported.value = true;
    void state.supportsHttp().then(ok => {
      httpSupported.value = ok;
    });
    text.value = '';
    fileName.value = '';
    readError.value = '';
    if (fileInput.value) fileInput.value.value = '';
  },
);

const parsed = ref<{ result: ImportResult | null; error: string | null }>({ result: null, error: null });
/** Parses on every change; an older parse that ends later (YAML loads its parser first) is ignored. */
let parseRun = 0;
watch(text, value => {
  const run = ++parseRun;
  if (!value.trim()) {
    parsed.value = { result: null, error: null };
    return;
  }
  parseImportAsync(value).then(
    result => {
      if (run === parseRun) parsed.value = { result, error: null };
    },
    (e: unknown) => {
      if (run === parseRun) parsed.value = { result: null, error: errorText(e) };
    },
  );
});

const FORMATS: Record<ImportFormat, string> = {
  native: 'Collections export',
  postman: 'Postman collection',
  'postman-environment': 'Postman environment',
  insomnia: 'Insomnia v4 export',
  'insomnia-v5': 'Insomnia v5 export',
  har: 'HAR file',
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const counts = computed(() => countByKind(parsed.value.result?.collections ?? []));

const summary = computed(() => {
  const r = parsed.value.result;
  if (!r) return '';
  const { graphql, http } = counts.value;
  const kinds = graphql && http ? ` (${graphql} GraphQL, ${http} REST)` : '';
  const parts = [
    r.collections.length ? plural(r.collections.length, 'collection', 'collections') : '',
    r.collections.length ? plural(graphql + http, 'request', 'requests') + kinds : '',
    r.environments.length ? plural(r.environments.length, 'environment', 'environments') : '',
    r.skipped.length ? `${r.skipped.length} left out` : '',
  ].filter(Boolean);
  return `${FORMATS[r.format]}: ${parts.join(', ') || 'nothing to import'}.`;
});

/** The storage cannot hold the file's REST requests: they are left out on import. */
const graphqlOnly = computed(() => !httpSupported.value && counts.value.http > 0);

/** Requests left out: the file's skipped ones, plus the REST requests when the storage cannot hold them. */
const leftOut = computed(() => {
  const r = parsed.value.result;
  if (!r) return [];
  return graphqlOnly.value ? [...r.skipped, ...withoutHttpRequests(r.collections).dropped] : r.skipped;
});

const canImport = computed(() => {
  const r = parsed.value.result;
  return !!r && (r.collections.length > 0 || r.environments.length > 0) && !importing.value;
});

async function onFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  readError.value = '';
  if (!file) return;
  fileName.value = file.name;
  try {
    text.value = await file.text();
  } catch (e) {
    // A rejected read would otherwise reach the explorer, which switches the whole plugin off.
    fileName.value = '';
    text.value = '';
    if (fileInput.value) fileInput.value.value = '';
    readError.value = `Could not read ${file.name}: ${errorText(e)}`;
  }
}

function onPaste(event: Event) {
  fileName.value = '';
  readError.value = '';
  text.value = (event.target as HTMLTextAreaElement).value;
}

async function confirm() {
  const r = parsed.value.result;
  if (!r || !canImport.value) return;
  importing.value = true;
  try {
    const done = await state.applyImport(r, { graphqlOnly: graphqlOnly.value });
    if (!done) return;
    const parts = [
      done.collections ? plural(done.collections, 'collection', 'collections') : '',
      done.collections ? plural(done.requests, 'request', 'requests') : '',
      done.environments ? plural(done.environments, 'environment', 'environments') : '',
    ].filter(Boolean);
    const skipped = leftOut.value.length ? ` Left out ${plural(leftOut.value.length, 'request', 'requests')}.` : '';
    props.api.ui.notify(`Imported ${parts.join(', ')}.${skipped}`);
    emit('close');
  } finally {
    importing.value = false;
  }
}
</script>

<template>
  <ExplorerDialog :open="open" title="Import" @close="emit('close')">
    <p class="gx-note">
      A Postman collection (v2.1 or v2.0) or environment, an Insomnia export (v4 JSON or v5 YAML), a HAR file from the
      browser's developer tools, or a collections export. Collections are added; nothing is replaced.
    </p>
    <label class="gx-field">
      <span>File</span>
      <input
        ref="fileInput"
        type="file"
        accept=".json,.yaml,.yml,.har,application/json,application/yaml"
        class="gx-input"
        aria-label="Import file"
        @change="onFile"
      />
    </label>
    <label v-if="!fileName" class="gx-field">
      <span>Or paste the file's text</span>
      <textarea class="gx-input gx-import-text" rows="5" spellcheck="false" :value="text" @input="onPaste" />
    </label>
    <p v-if="readError" class="gx-import-error" role="alert">{{ readError }}</p>
    <p v-else-if="parsed.error" class="gx-import-error" role="alert">{{ parsed.error }}</p>
    <div v-else-if="parsed.result" class="gx-import-summary" aria-live="polite">
      <p class="gx-text">{{ summary }}</p>
      <p v-if="graphqlOnly" class="gx-import-error" role="alert">
        This collections server stores GraphQL requests only. Upgrade vue-graphql-explorer-collections on the server to
        import REST requests; until then they are left out.
      </p>
      <template v-if="leftOut.length">
        <p class="gx-note">Left out ({{ leftOut.length }}):</p>
        <ul class="gx-import-list">
          <li v-for="(name, i) in leftOut.slice(0, 20)" :key="i">{{ name }}</li>
          <li v-if="leftOut.length > 20">and {{ leftOut.length - 20 }} more</li>
        </ul>
      </template>
      <p v-for="note in parsed.result.notes" :key="note" class="gx-note">{{ note }}</p>
    </div>
    <template #actions>
      <button type="button" @click="emit('close')">Cancel</button>
      <button type="button" :disabled="!canImport" @click="confirm">
        {{ graphqlOnly ? 'Import GraphQL requests only' : 'Import' }}
      </button>
    </template>
  </ExplorerDialog>
</template>

<style>
/* Portalled to <body>: not scoped. */
.gx-import-text {
  font-family: var(--font-family-mono, monospace);
  font-size: var(--font-size-hint);
  resize: vertical;
}

.gx-import-error {
  color: hsl(var(--color-error));
  margin: 0 0 var(--px-8);
}

.gx-import-list {
  font-size: var(--font-size-hint);
  margin: 0 0 var(--px-8);
  max-height: 120px;
  overflow-y: auto;
  padding-left: var(--px-16, 16px);
}
</style>
