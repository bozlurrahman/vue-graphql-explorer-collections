import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue2';

// The plugin is linked from ../.. and has its own node_modules; dedupe so one copy of Vue and of the explorer loads.
// The demo server (`npm run playground:server`); DEMO_SERVER=http://localhost:4101 when PORT=4101 runs it elsewhere.
const demoServer = process.env.DEMO_SERVER ?? 'http://localhost:4100';

export default defineConfig({
  plugins: [vue()],
  resolve: { dedupe: ['vue', 'vue-demi', 'graphql', 'vue-graphql-explorer'] },
  // Same-origin proxy to the demo server (`npm run playground:server` in the root).
  // VITE_PROXY_TARGET=http://host:port points it at another GraphQL server.
  server: {
    proxy: {
      '/graphql': { target: process.env.VITE_PROXY_TARGET ?? demoServer },
      // The collections handler always runs on the demo server.
      '/collections': { target: demoServer },
      // The demo REST API (REST requests); also reachable cross-origin at the demo server itself.
      '/api': { target: demoServer },
    },
  },
});
