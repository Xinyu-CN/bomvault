import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, vi } from 'vitest';
import { resetDbClient } from '@/server/db';

/** Create a fresh SQLite file for this suite without resetting an existing database. */
export function useTestDb() {
  let dir: string | undefined;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'benchstock-'));
    vi.stubEnv('DATABASE_URL', `file:${join(dir, 'test.db')}`);
    const root = resolve(__dirname, '../..');
    execFileSync(join(root, 'node_modules/.bin/prisma'), ['db', 'push', '--skip-generate'], {
      cwd: root,
      stdio: 'pipe',
    });
  }, 120000);

  afterAll(async () => {
    await resetDbClient();
    vi.unstubAllEnvs();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
}
