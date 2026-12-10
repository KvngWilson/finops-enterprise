import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';

const envFile = resolve(__dirname, '../.env');

if (existsSync(envFile)) {
    loadEnvFile(envFile);
}

export default defineConfig({
    testDir: './e2e',

    use: {
        baseURL: 'http://localhost:3128',

        viewport: {
            width: 1440,
            height: 1000
        }
    },

    reporter: 'list',
    timeout: 60000
});