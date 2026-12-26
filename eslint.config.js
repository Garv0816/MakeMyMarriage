import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['**/dist/**', '**/coverage/**', '**/playwright-report/**', '**/test-results/**'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['client/src/**/*.{js,jsx}'],
    languageOptions: {
      globals: { ...globals.browser, __LOCAL_AUTH__: 'readonly' },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
]
