export default {
  expect: { timeout: 12000 },
  testDir: '.',
  outputDir: '../../../.playwright-results',
  testMatch: 'effort.ts',
  workers: 1,
  reporter: 'line',
  use: { baseURL: process.env.VARIANT === 'main' ? 'http://127.0.0.1:4174' : 'http://127.0.0.1:4173' },
};
