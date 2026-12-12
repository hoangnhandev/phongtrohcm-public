import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  output: 'server',
  build: {
    inlineStylesheets: 'always',
  },
  devToolbar: {
    enabled: false,
  },
  adapter: cloudflare({
    platformProxy: {
      enabled: true,
    },
    workerEntryPoint: {
      path: 'src/worker.ts',
    },
  }),
  vite: {
    ssr: {
      external: ['node:crypto', 'node:fs', 'node:path'],
    },
  },
});
