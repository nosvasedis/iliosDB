import { readFileSync, readdirSync } from 'node:fs';
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * Most test files only call functions, so they can share a worker instead of loading the app again each time.
 * A file that replaces modules, globals or time, draws screens or starts a database gets a worker of its own.
 * The choice is made from the file's own text, so new tests need no registration.
 */
const NEEDS_OWN_WORKER =
  /@vitest-environment|vi\.(mock|doMock|hoisted|stub\w+|spyOn|useFakeTimers|setSystemTime|resetModules)\b|PGlite|appDatabase|globalThis|localStorage|process\.env|@testing-library/;

const testFiles = readdirSync('tests', { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.test\.tsx?$/.test(file))
  .map((file) => file.replaceAll('\\', '/'));
const ownWorker = testFiles.filter((file) => NEEDS_OWN_WORKER.test(readFileSync(`tests/${file}`, 'utf8')));

export default defineConfig({
  define: { __ILIOS_BUILD_ID__: JSON.stringify('test') },
  plugins: [react()],
  test: {
    // Each PGlite suite boots its own WASM Postgres; more workers time out or run out of memory.
    maxWorkers: 4,
    projects: [
      // dir: only this checkout's tests, never the copies under .worktrees/ and .claude/.
      { extends: true, test: { name: 'shared', dir: 'tests', isolate: false, exclude: [...configDefaults.exclude, ...ownWorker] } },
      { extends: true, test: { name: 'own', dir: 'tests', include: ownWorker } },
    ],
  },
});
