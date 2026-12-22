import { describe, expect, test } from 'vitest';

// Checks the Vitest setup: every module without DOM at import time loads in Node, including pdf.js with its
// Vite "?url" font imports. The engine tests of the audit build on these imports.
const modules = ['geometry', 'project', 'planning', 'costs', 'mounting', 'optimizer', 'exports', 'share', 'pdf'];

describe('modules load under Vitest', () => {
  for (const name of modules) {
    test(name, async () => {
      const module = await import(`../../src/${name}.js`);
      expect(Object.keys(module).length).toBeGreaterThan(0);
    });
  }
});
