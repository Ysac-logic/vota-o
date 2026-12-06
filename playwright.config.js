import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120000,
  workers: 1,
  reporter: 'list',
  use: { channel: process.env.NAVEGADOR || 'msedge', locale: 'pt-BR', actionTimeout: 15000 }
});
