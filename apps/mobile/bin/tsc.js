#!/usr/bin/env node
/**
 * Runs the TypeScript compiler this app depends on (`typescript` in its package.json), the one ts-jest loads.
 *
 * The workspace hoists a different TypeScript (5.x, shared by the other packages) to the repository root and its
 * `node_modules/.bin/tsc` is the only `tsc` on the path, so a bare `yarn tsc` here would type-check with that version
 * while ts-jest, which resolves `typescript` from this directory, compiles the tests with the app's own. Resolving
 * the package the same way ts-jest does keeps the type check and the tests on one compiler. Arguments are passed
 * through to tsc.
 */
const path = require('node:path');

require(path.join(path.dirname(require.resolve('typescript/package.json')), 'bin', 'tsc'));
