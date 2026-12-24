import { chromium } from '@playwright/test';

// With --compare, serve the baseline on 4174 and the candidate on 4173.
// Reverse pair order on alternate rounds to limit drift from machine load.
const compare = process.argv.includes('--compare');
const browser = await chromium.launch();
try {
  console.log(browser.version());
  for (let run = 1; run <= 5; run++) {
    const ports = compare ? [4174, 4173] : [4173];
    for (const port of run % 2 ? ports : ports.reverse()) {
      await measure(run, port);
    }
  }
} finally {
  await browser.close();
}

async function measure(run, port) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 80, downloadThroughput: 500000, uploadThroughput: 125000, connectionType: 'cellular4g',
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    new PerformanceObserver(list => {
      window.lastPaint = list.getEntries().at(-1).startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.getByText('Continue with Google', { exact: true }).waitFor();
  const welcome = await page.evaluate(() => performance.now());
  await page.waitForTimeout(1500);
  console.log(run, port, await page.evaluate(welcome => {
    const scripts = performance.getEntriesByType('resource').filter(r => r.name.endsWith('.js'));
    return {
      fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime,
      lcp: window.lastPaint, welcome: Math.round(welcome),
      raw: scripts.reduce((n, r) => n + r.decodedBodySize, 0),
      gzip: scripts.reduce((n, r) => n + r.encodedBodySize, 0),
    };
  }, welcome));
  await context.close();
}
