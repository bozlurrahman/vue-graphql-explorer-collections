<template>
  <GraphqlExplorer
    url="/graphql"
    :headers="headers"
    storage-key="collections-playground"
    :default-query="defaultQuery"
    url-editable
    :plugins="plugins"
  />
</template>

<script setup lang="ts">
import { GraphqlExplorer } from 'vue-graphql-explorer/vue3';
import { createCollectionsPlugin } from 'vue-graphql-explorer-collections/vue3';

// Shared collections on the demo server (proxied, see vite.config.ts). `{ storage: 'local' }` keeps them in this
// browser instead.
const plugins = [createCollectionsPlugin({ url: '/collections' })];

// Host headers: a real host passes its token here. The plugin never stores them.
const headers = () => ({ 'x-playground': 'vue3' });
const defaultQuery = 'query Books {\n  books {\n    id\n    title\n    author\n  }\n}\n';
</script>
