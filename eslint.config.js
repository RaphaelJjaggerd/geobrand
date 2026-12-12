import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'

import boundaries from './eslint/boundaries.js'

const domOnly = Object.keys(globals.browser).filter((name) => !(name in globals.nodeBuiltin))

export default tseslint.config(
  {
    ignores: [
      '.output/',
      'rooms/dist/',
      '.tanstack/',
      'docs/',
      'data/',
      'public/',
      'src/routeTree.gen.ts',
      'test-results/',
      'playwright-report/',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    plugins: { local: { rules: { boundaries } } },
    rules: {
      'local/boundaries': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'dangerouslySetInnerHTML is not allowed.',
        },
        {
          selector: "Property[key.name='dangerouslySetInnerHTML']",
          message: 'dangerouslySetInnerHTML is not allowed.',
        },
      ],
    },
  },
  {
    // One place per feature for server functions, so none ships unseen by that
    // feature's checks (the admin's role refusal test reads only there).
    ignores: ['src/features/*/functions.ts', 'src/features/dev/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@tanstack/react-start',
              importNames: ['createServerFn'],
              message: 'Server functions go in src/features/<feature>/functions.ts.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['eslint/**/*.js', '*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/core/**', 'src/shared/geo/engine/**', 'rooms/**'],
    rules: { 'no-restricted-globals': ['error', ...domOnly] },
  },
)
