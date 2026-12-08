<!-- Ctrl+S on a request that someone else changed or deleted meanwhile (shared collections, server adapter).
     Mounted as a header item: always rendered, shows nothing until it opens. -->
<script setup lang="ts">
import { computed } from 'vue-demi';
import { ExplorerDialog, type ExplorerPluginApi } from 'vue-graphql-explorer/plugin';
import { stateFor } from '../state';

interface Props {
  api: ExplorerPluginApi;
}
const props = defineProps<Props>();

const state = stateFor(props.api);
const { conflict } = state;

const title = computed(() => (conflict.current ? 'Changed elsewhere' : 'Deleted elsewhere'));
</script>

<template>
  <div class="gx-conflict">
    <ExplorerDialog :open="conflict.open" :title="title" @close="state.resolveConflict('cancel')">
      <p v-if="conflict.current" class="gx-note">
        Someone else saved "{{ conflict.current.name }}" after you opened it. Overwrite their change with this tab, or
        load the saved version into this tab (your edits in it are lost).
      </p>
      <p v-else class="gx-note">Someone else deleted this request after you opened it. Save it as a new request?</p>
      <template #actions>
        <button type="button" @click="state.resolveConflict('cancel')">Cancel</button>
        <template v-if="conflict.current">
          <button type="button" @click="state.resolveConflict('discard')">Load saved version</button>
          <button type="button" @click="state.resolveConflict('overwrite')">Overwrite</button>
        </template>
        <button v-else type="button" @click="state.resolveConflict('saveAsNew')">Save as new…</button>
      </template>
    </ExplorerDialog>
  </div>
</template>
