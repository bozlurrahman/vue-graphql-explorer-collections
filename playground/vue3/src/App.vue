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

// Local storage for now; the server adapter (`url`) comes with 0.1.0 (COL-05).
const plugins = [createCollectionsPlugin({ storage: 'local' })];

// Host headers: a real host passes its token here. The plugin never stores them.
const headers = () => ({ 'x-playground': 'vue3' });
const defaultQuery = 'query Books {\n  books {\n    id\n    title\n    author\n  }\n}\n';
</script>
