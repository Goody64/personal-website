import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: [
      'dist/',
      'dist-db/',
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
    files: ['scripts/**', 'tests/**', 'tests-db/**', '*.config.js'],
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
    // Bank import code: left as it is until the money app decides what to keep.
    files: ['apps/life/js/lifeerp-extensions.js'],
    rules: { 'no-unused-vars': 'off', 'prefer-const': 'off' },
  },
];
