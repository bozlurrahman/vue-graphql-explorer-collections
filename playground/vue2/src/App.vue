<template>
  <div style="height: 100%">
    <GraphqlExplorer
      url="/graphql"
      :headers="headers"
      storage-key="collections-playground"
      :default-query="defaultQuery"
      url-editable
      :plugins="plugins"
    />
  </div>
</template>

<script setup lang="ts">
import { GraphqlExplorer } from 'vue-graphql-explorer/vue2';
import { createCollectionsPlugin } from 'vue-graphql-explorer-collections/vue2';

// Shared collections on the demo server (proxied, see vite.config.ts). `{ storage: 'local' }` keeps them in this
// browser instead.
const plugins = [createCollectionsPlugin({ url: '/collections' })];

// Host headers: a real host passes its token here. The plugin never stores them.
const headers = () => ({ 'x-playground': 'vue2' });
const defaultQuery = 'query Books {\n  books {\n    id\n    title\n    author\n  }\n}\n';
</script>
