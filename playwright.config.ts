import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:4321';
const useExternalServer = Boolean(process.env.BASE_URL);

const smokeUse = {
  chromium: devices['Desktop Chrome'],
  webkit: devices['Desktop Safari'],
} as const;

function smokeProject(browser: keyof typeof smokeUse, width: 390 | 1440, height: 844 | 900) {
  return {
    name: `${browser}-${width}`,
    testMatch: /smoke\.spec\.ts|t36-guest-banner-flash\.spec\.ts/,
    use: {
      ...smokeUse[browser],
      viewport: { width, height },
    },
  };
}

const camNangUse = {
  chromium: devices['Desktop Chrome'],
  webkit: devices['Desktop Safari'],
} as const;

// Issue #57: cam-nang specs must pass on Chromium AND WebKit, mobile + desktop.
function camNangProject(browser: keyof typeof camNangUse, width: 390 | 1440, height: 844 | 900) {
  return {
    name: `cam-nang-${browser}-${width}`,
    testMatch: /cam-nang[^/]*\.spec\.ts$/,
    use: {
      ...camNangUse[browser],
      viewport: { width, height },
    },
  };
}

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /smoke\.spec\.ts$|cam-nang[^/]*\.spec\.ts$|t36-guest-banner-flash\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },
    smokeProject('chromium', 390, 844),
    smokeProject('chromium', 1440, 900),
    smokeProject('webkit', 390, 844),
    smokeProject('webkit', 1440, 900),
    camNangProject('chromium', 390, 844),
    camNangProject('chromium', 1440, 900),
    camNangProject('webkit', 390, 844),
    camNangProject('webkit', 1440, 900),
    {
      name: 't42-webkit-390',
      testMatch: /t42-.*\.spec\.ts$/,
      use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 't42-webkit-1440',
      testMatch: /t42-.*\.spec\.ts$/,
      use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 't43-webkit-390',
      testMatch: /t43-.*\.spec\.ts$/,
      use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } },
    },
    {
      name: 't43-webkit-1440',
      testMatch: /t43-.*\.spec\.ts$/,
      use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } },
    },
  ],
  ...(useExternalServer
    ? {}
    : {
        webServer: {
          command:
            'CI=true npx wrangler d1 migrations apply phongtrohcm-db --local && APP_ENV=staging npx tsx src/db/seed-demo.ts && APP_ENV=staging npx astro dev --host 127.0.0.1 --port 4321',
          url: 'http://127.0.0.1:4321/api/v1/health',
          reuseExistingServer: !process.env.CI,
          timeout: 90_000,
        },
      }),
});
