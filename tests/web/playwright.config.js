const { defineConfig, devices } = require('@playwright/test');
const fs = require('node:fs');

const systemChrome = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']
  .find(candidate => fs.existsSync(candidate));

module.exports = defineConfig({
  testDir: '.',
  testMatch: ['server.spec.js', 'state.spec.js', 'settings.spec.js', 'recorder.spec.js'],
  timeout: 30000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.BETR_URL || 'http://127.0.0.1:47615',
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: process.env.BETR_CHROME || (process.env.CI ? undefined : systemChrome),
      args: ['--no-sandbox', '--disable-gpu'],
    },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], channel: undefined, viewport: { width: 960, height: 900 } } },
  ],
});