import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  outDir: 'dist',
  clean: true,
  splitting: false,
  sourcemap: true,
  // dependencies (incl. @kollege/shared dist and the dynamically imported @kollege/mcp/http) resolve from node_modules
});
