import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { readDbError } from './scripts/lint-db-errors.mjs';

// Written before the limits below. Remove a file from this list when it is rewritten.
const OLD_FILES = [
  'apps/life/js/admin.js',
  'apps/life/js/dataService.js',
  'apps/life/js/lifeerp-extensions.js',
  'apps/travel/js/travel.js',
];

export default [
  {
    ignores: [
      'dist/',
      'dist-db/',
      'dist-test/',
      'test-results/',
      'test-results-db/',
      'playwright-report/',
      'supabase/',
      '**/admin-config.js',
      '**/*config.js.example',
    ],
  },
  js.configs.recommended,
  {
    files: ['scripts/**', 'tests/**', 'tests-db/**', '.claude/**', '*.config.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Plain browser scripts that share globals through `window`.
    files: ['apps/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.browser,
        ...globals.serviceworker,
        supabase: 'readonly',
        Chart: 'readonly',
        tailwind: 'writable',
        esc: 'readonly',
        jsArg: 'readonly',
        safeUrl: 'readonly',
        SUPABASE_CONFIG: 'readonly',
        SIGNUP_ACCESS_KEY: 'readonly',
        TRAVEL_OWNER_ID: 'readonly',
        TRAVEL_OWNER_EMAIL: 'readonly',
      },
    },
  },
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: ['apps/**/*.{ts,tsx}'] })),
  { ...reactHooks.configs.flat.recommended, files: ['apps/**/*.{ts,tsx}'] },
  {
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-implied-eval': 'error',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    files: ['apps/**', 'scripts/**', '.claude/**'],
    ignores: OLD_FILES,
    plugins: { local: { rules: { 'read-db-error': readDbError } } },
    rules: {
      'local/read-db-error': 'error',
      'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      complexity: ['error', 12],
      'max-depth': ['error', 3],
      'max-params': ['error', 4],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'AssignmentExpression > MemberExpression.left[property.name=/^(inner|outer)HTML$/]',
          message: 'Use textContent or build elements. Raw HTML can run code from saved text.',
        },
        {
          selector: 'CallExpression > MemberExpression.callee[property.name="insertAdjacentHTML"]',
          message: 'Use append() with elements. Raw HTML can run code from saved text.',
        },
        {
          selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
          message: 'Render text or elements. Raw HTML can run code from saved text.',
        },
      ],
    },
  },
  {
    // TypeScript already reports these, and knows about types.
    files: ['apps/**/*.{ts,tsx}'],
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  {
    // Bank import code: left as it is until the money app decides what to keep.
    files: ['apps/life/js/lifeerp-extensions.js'],
    rules: { 'no-unused-vars': 'off', 'prefer-const': 'off' },
  },
];
