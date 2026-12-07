// One source, three library builds:
//   vite build --mode vue3    ->  dist/vue3    browser entry, @vitejs/plugin-vue (Vue 3 compiler)
//   vite build --mode vue2    ->  dist/vue2    browser entry, @vitejs/plugin-vue2 + Vue 2.7 from toolchain/vue2
//   vite build --mode server  ->  dist/server  Node entry (no Vue), for the host's own server
// Peer dependencies and dependencies stay external; the host provides them.
import { builtinModules, createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type PluginOption } from 'vite';
import vue3 from '@vitejs/plugin-vue';
import pkg from './package.json' with { type: 'json' };
import trimEdgeWhitespace from './toolchain/vue2/trim-edge-whitespace.mjs';

// Vue 2.7 and its SFC plugin live in toolchain/vue2/node_modules, so the root can keep Vue 3.
const requireVue2 = createRequire(fileURLToPath(new URL('./toolchain/vue2/package.json', import.meta.url)));

const external = [
  ...Object.keys(pkg.peerDependencies),
  ...Object.keys(pkg.dependencies),
  ...Object.keys((pkg as { optionalDependencies?: Record<string, string> }).optionalDependencies ?? {}),
].map(name => new RegExp(`^${name}(/.*)?$`));

const src = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

export default defineConfig(({ mode }) => {
  if (mode === 'server') {
    return {
      build: {
        target: 'node18',
        outDir: 'dist/server',
        emptyOutDir: true,
        sourcemap: false,
        ssr: true,
        lib: { entry: src('server/index.ts'), formats: ['es'], fileName: () => 'index.js' },
        rollupOptions: { external: [...external, ...builtinModules, /^node:/] },
      },
    };
  }

  const target = mode === 'vue2' ? 'vue2' : 'vue3';
  const plugin: PluginOption =
    target === 'vue2'
      ? requireVue2('@vitejs/plugin-vue2').default({
          compiler: requireVue2('vue/compiler-sfc'),
          // Match Vue 3: condense whitespace, and drop it around {{ }} at element edges (see the module).
          template: { compilerOptions: { whitespace: 'condense', modules: [trimEdgeWhitespace] } },
        })
      : vue3();

  return {
    plugins: [plugin],
    build: {
      // Vue 2.7 hosts often still build with webpack 4 (Nuxt 2, Vue CLI 4), whose parser rejects `?.`, `??`
      // and `||=`. ES2019 output lowers them; the Vue 3 build keeps Vite's modern default.
      ...(target === 'vue2' ? { target: 'es2019' } : {}),
      outDir: `dist/${target}`,
      emptyOutDir: true,
      sourcemap: false,
      cssCodeSplit: false,
      lib: { entry: src('index.ts'), formats: ['es'], fileName: () => 'index.js', cssFileName: 'style' },
      rollupOptions: {
        external,
        // Source imports `vue-graphql-explorer/plugin`; each build points at the explorer build of the same Vue, so a
        // host that switched one package by hand cannot mix Vue 2 and Vue 3 code.
        output: { paths: { 'vue-graphql-explorer/plugin': `vue-graphql-explorer/${target}/plugin` } },
      },
    },
  };
});
