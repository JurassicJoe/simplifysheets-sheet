import tseslint from 'typescript-eslint';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import reactHooks from 'eslint-plugin-react-hooks';

const banned = {
  paths: [
    { name: 'react', message: 'Use preact. React imports are banned.' },
    { name: 'react-dom', message: 'Use preact. React imports are banned.' },
    { name: 'preact/compat', message: 'No compat layer. Write plain Preact.' },
    { name: '@preact/signals', message: 'No signals. Use the single useReducer.' },
    { name: '@preact/signals-core', message: 'No signals. Use the single useReducer.' },
  ],
  patterns: [{ group: ['react/*', 'react-dom/*'], message: 'React imports are banned.' }],
};

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**'] },
  ...tseslint.configs.recommended,
  jsxA11y.flatConfigs.recommended,
  { plugins: { 'react-hooks': reactHooks }, rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' } },
  { rules: { 'no-restricted-imports': ['error', banned] } },
  {
    // The core and tokenizer stay framework-free, and island code never imports page data.
    files: ['src/core/**', 'src/tokenizer.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: banned.paths, patterns: [...banned.patterns, { group: ['preact', 'preact/*'], message: 'The core must not depend on a UI framework.' }] },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: "CallExpression[callee.name='useState']", message: 'Use the single useReducer instead of useState.' },
        { selector: "ImportDeclaration[source.value=/\.(json|md)$/]", message: 'Page data comes in as props, never as an import.' },
      ],
    },
  },
);
