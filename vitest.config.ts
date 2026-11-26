import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['tests/**/*.test.ts'],
        testTimeout: 60_000,
        hookTimeout: 30_000,
        env: {
            CRAWLEE_STORAGE_DIR: join(tmpdir(), 'wof-vitest-storage'),
            CRAWLEE_PERSIST_STORAGE: 'false',
            CRAWLEE_LOG_LEVEL: 'ERROR',
        },
    },
});
