import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue2';

// The plugin is linked from ../.. and has its own node_modules; dedupe so one copy of Vue and of the explorer loads.
export default defineConfig({
  plugins: [vue()],
  resolve: { dedupe: ['vue', 'vue-demi', 'graphql', 'vue-graphql-explorer'] },
  // Same-origin proxy to the demo server (`npm run playground:server` in the root).
  // VITE_PROXY_TARGET=http://host:port points it at another GraphQL server.
  server: {
    proxy: { '/graphql': { target: process.env.VITE_PROXY_TARGET ?? 'http://localhost:4100' } },
  },
});
