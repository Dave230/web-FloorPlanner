import { defineConfig } from 'vitest/config';

// Vitest runs the new unit tests (tests/unit/*.test.js). The older node:test files (*.test.mjs) stay on `npm test`.
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'node',
    testTimeout: 30_000
  }
});
