import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type PluginOption, type ProxyOptions } from 'vite';
import { directProxy, directStubs, mintDevToken, POSTGREST_DIRECT_URL, repoRootFrom } from './dev/direct';

const here = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_URL = process.env.SCHAFFE_BACKEND_URL ?? 'http://127.0.0.1:6743';
const PORT = Number(process.env.SCHAFFE_FRONTEND_PORT ?? 6744);

export default defineConfig(({ command }) => {
  const plugins: PluginOption[] = [react()];
  let proxy: Record<string, ProxyOptions> = {
    '^/api(?:/|$)': { target: BACKEND_URL, changeOrigin: false },
    '^/mcp(?:/|$)': { target: BACKEND_URL, changeOrigin: false },
    '^/\\.well-known/oauth-': { target: BACKEND_URL, changeOrigin: false },
  };

  // Dev-only: talk to PostgREST directly, stub the BFF auth endpoints (see README).
  if (command === 'serve' && process.env.SCHAFFE_DEV_DIRECT === '1') {
    const { token, claims } = mintDevToken(repoRootFrom(here));
    console.log(`[schaffe] SCHAFFE_DEV_DIRECT=1 → /api/rest → ${POSTGREST_DIRECT_URL} as ${claims.email ?? claims.sub} (${claims.role})`);
    plugins.push(directStubs(claims));
    proxy = { ...directProxy(token), ...proxy };
  }

  return {
    plugins,
    // `pnpm dev` and `pnpm mock` can run side by side
    cacheDir: `node_modules/.vite/${PORT}`,
    resolve: { alias: { '@': path.resolve(here, 'src') } },
    server: { port: PORT, strictPort: true, host: '127.0.0.1', proxy },
    preview: { port: PORT, strictPort: true, proxy },
    build: {
      chunkSizeWarningLimit: 1600,
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) return 'echarts';
            if (id.includes('node_modules/antd') || id.includes('node_modules/@ant-design') || id.includes('node_modules/rc-')) return 'antd';
            return undefined;
          },
        },
      },
    },
  };
});
