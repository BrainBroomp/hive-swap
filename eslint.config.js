import { globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import svelte from 'eslint-plugin-svelte';
import tailwindcss from 'eslint-plugin-tailwindcss';
import globals from 'globals';
import tsParser from 'typescript-eslint';
import svelteConfig from './svelte.config.js';

export default tseslint.config(
  globalIgnores(['dist/**', 'node_modules/**', 'coverage/**']),
  {
    // Legacy React files carry react-hooks disable directives that are no-ops here.
    linterOptions: { reportUnusedDisableDirectives: 'off' },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs['flat/recommended'],
  {
    files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        extraFileExtensions: ['.svelte'],
        parser: tsParser.parser,
        svelteConfig,
      },
    },
    rules: {
      'svelte/valid-compile': 'error',
    },
  },
  {
    ...tailwindcss.configs.recommended,
    settings: {
      tailwindcss: {
        cssConfigPath: './src/app.css',
      },
    },
    rules: {
      ...tailwindcss.configs.recommended.rules,
      'tailwindcss/classnames-order': 'warn',
      // TODO(cutover): enable once legacy CSS class names in src/styles.css are migrated to Tailwind.
      'tailwindcss/no-custom-classname': 'off',
    },
  },
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      // Legacy React files disable react-hooks/exhaustive-deps inline; provide a no-op
      // rule definition so those directives resolve until the Svelte cutover removes them.
      'react-hooks': {
        rules: { 'exhaustive-deps': { create: () => ({}) } },
      },
    },
    rules: {
      // TODO(cutover): re-enable as strict error once legacy React tree is replaced.
      '@typescript-eslint/no-unused-vars': 'warn',
      'prefer-const': 'warn',
    },
  },
);

