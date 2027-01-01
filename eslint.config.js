import js from '@eslint/js';
import globals from 'globals';

// Written before the limits below. Remove a file from this list when it is rewritten.
const OLD_FILES = [
  'apps/life/js/admin.js',
  'apps/life/js/dataService.js',
  'apps/life/js/lifeerp-extensions.js',
  'apps/travel/js/travel.js',
];

const DB_CALL = 'AwaitExpression:has(MemberExpression[property.name=/^(select|insert|update|upsert|delete|rpc)$/])';
const DB_ERROR = 'Read `error` from this database call and tell the user when it fails.';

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
    rules: {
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
        { selector: `ExpressionStatement > ${DB_CALL}`, message: DB_ERROR },
        {
          selector: `VariableDeclarator[id.type="ObjectPattern"]:not(:has(ObjectPattern > Property[key.name="error"])) > ${DB_CALL}.init`,
          message: DB_ERROR,
        },
      ],
    },
  },
  {
    // Bank import code: left as it is until the money app decides what to keep.
    files: ['apps/life/js/lifeerp-extensions.js'],
    rules: { 'no-unused-vars': 'off', 'prefer-const': 'off' },
  },
];
