'use strict';

const firebaseRulesPlugin = require('@firebase/eslint-plugin-security-rules');

module.exports = [
  {
    ignores: ['node_modules/**/*', 'dist/**/*', 'shared/**/*', 'web/**/*']
  },
  firebaseRulesPlugin.default.configs['flat/recommended']
];
