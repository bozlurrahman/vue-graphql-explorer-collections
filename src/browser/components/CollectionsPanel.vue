<script setup lang="ts">
// Sidebar panel of the collections plugin. COL-01 scaffold: empty state only; the tree comes in COL-03.
defineProps<{
  /** ExplorerPluginApi from vue-graphql-explorer/plugin (typed once core 0.3.0-beta.1 is on npm, COL-03). */
  api?: unknown;
}>();
</script>

<template>
  <section class="gx-collections">
    <h2 class="gx-collections-title">Collections</h2>
    <p class="gx-collections-empty">No collections yet.</p>
  </section>
</template>

<style scoped>
.gx-collections {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gx-collections-title {
  margin: 0;
  font-size: 1.1em;
  font-weight: 600;
}

.gx-collections-empty {
  margin: 0;
  opacity: 0.7;
}
</style>
