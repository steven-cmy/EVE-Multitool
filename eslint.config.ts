import { globalIgnores } from 'eslint/config'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import pluginVue from 'eslint-plugin-vue'
import pluginVitest from '@vitest/eslint-plugin'
import pluginPlaywright from 'eslint-plugin-playwright'
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting'

// To allow more languages other than `ts` in `.vue` files, uncomment the following lines:
// import { configureVueProject } from '@vue/eslint-config-typescript'
// configureVueProject({ scriptLangs: ['ts', 'tsx'] })
// More info at https://github.com/vuejs/eslint-config-typescript/#advanced-setup

export default defineConfigWithVueTs(
  {
    name: 'app/files-to-lint',
    files: ['**/*.{ts,mts,tsx,vue}'],
  },

  globalIgnores(['**/dist/**', '**/dist-capture/**', 'helper/target/**', '**/dist-ssr/**', '**/coverage/**', '**/.wt-*/**']),

  // 市场数据只能通过门面 `@/api/market` 取；数据源内部的 import 不受限制
  {
    name: 'app/market-imports',
    files: ['src/**/*.{ts,mts,tsx,vue}'],
    ignores: ['src/core/capabilities/prices/**', 'src/core/industry/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/api/esi/market',
              message: 'Use the @/api/market facade instead of calling ESI market directly.',
            },
            {
              name: '@/api/market/esiSource',
              message: 'Use the @/api/market facade instead of a concrete market source.',
            },
            {
              name: '@/api/esi/industry',
              message: 'Use the @/api/industry facade instead of calling ESI industry directly.',
            },
          ],
          patterns: [
            {
              group: ['**/api/esi/market', '**/esi/market', '**/market/esiSource', '**/esi/industry'],
              message: 'Use the @/api/market (or @/api/industry) facade instead of ESI directly.',
            },
          ],
        },
      ],
    },
  },

  pluginVue.configs['flat/essential'],
  vueTsConfigs.recommended,

  // Semicolon rules configuration
  {
    name: 'app/semicolon-rules',
    files: ['**/*.{ts,mts,tsx,vue}'],
    rules: {
      'semi': ['error', 'always'],
      'semi-spacing': ['error', { before: false, after: true }],
      'semi-style': ['error', 'last'],
      '@typescript-eslint/semi': ['error', 'always'],
    },
  },

  // 这些脚本不过类型检查，未定义的变量只能在这里查出来
  {
    name: 'app/script-globals',
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: Object.fromEntries(
        ['AbortSignal', 'Blob', 'Buffer', 'DecompressionStream', 'Response', 'TextDecoder', 'TextEncoder', 'URL', 'clearTimeout', 'console', 'fetch', 'process', 'setTimeout', 'structuredClone'].map(
          (name) => [name, 'readonly'],
        ),
      ),
    },
    rules: { 'no-undef': 'error' },
  },

  {
    ...pluginVitest.configs.recommended,
    files: ['src/**/__tests__/*'],
  },

  {
    ...pluginPlaywright.configs['flat/recommended'],
    files: ['e2e/**/*.{test,spec}.{js,ts,jsx,tsx}'],
  },
  skipFormatting,
)
