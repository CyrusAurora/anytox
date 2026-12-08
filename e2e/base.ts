import { expect, test as base } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    await use(page);

    if (testInfo.status !== testInfo.expectedStatus) {
      const dir = path.resolve('e2e', 'screenshots');
      await mkdir(dir, { recursive: true });
      const name = testInfo.title
        .replace(/[^A-Za-z0-9_.-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 100);
      await page
        .screenshot({ path: path.join(dir, `${name === '' ? 'test' : name}.png`), fullPage: true })
        .catch(() => undefined);
    }
  },
});

export { expect };
