import { defineConfig, devices } from '@playwright/test';

/**
 * Safari is the reference browser (ADR-020), so every project runs in WebKit. The pages are opened
 * at the machine's LAN address over plain HTTP: that is an *insecure context*, unlike 127.0.0.1,
 * which is where `crypto.randomUUID` and friends would silently work and then fail at the table.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['./reporters/machine-skips.mjs']],
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'iPhone (WebKit)', use: { ...devices['iPhone 15'] } },
    { name: 'iPad (WebKit)', use: { ...devices['iPad Pro 11'] } },
    { name: 'Desktop Safari (WebKit)', use: { ...devices['Desktop Safari'] } },
  ],
});
