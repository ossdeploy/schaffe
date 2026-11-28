// Extends the workspace config with React-specific rules for the frontend.
// (Globs in the root config are relative to the repo root, so browser globals are re-declared here.)
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import root from '../../eslint.config.mjs';

export default tseslint.config(
  ...root,
  { ignores: ['dist/**', 'test-results/**', 'playwright-report/**'] },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    files: ['scripts/**/*.{js,mjs}', 'vite.config.ts', 'dev/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
  },
);
