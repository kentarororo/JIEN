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
    window.tasks = [];
    new PerformanceObserver(list => {
      for (const task of list.getEntries()) window.tasks.push([task.startTime, task.duration]);
    }).observe({ type: 'longtask', buffered: true });
    new PerformanceObserver(list => {
      const entry = list.getEntries().at(-1);
      window.lastPaint = entry.startTime;
      window.paintRole = entry.element?.getAttribute('role') ?? entry.element?.tagName;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.getByText('Continue with Google', { exact: true }).waitFor();
  const welcome = await page.evaluate(() => performance.now());
  await page.waitForTimeout(1500);
  const metrics = await page.evaluate(welcome => {
    const scripts = performance.getEntriesByType('resource').filter(r => r.name.endsWith('.js'));
    return {
      fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime,
      lcp: window.lastPaint, paintRole: window.paintRole, welcome: Math.round(welcome),
      entryEnd: Math.round(Math.max(...scripts.map(r => r.responseEnd))),
      busy: Math.round(window.tasks.filter(([start]) => start < welcome).reduce((n, [,ms]) => n + ms, 0)),
      raw: scripts.reduce((n, r) => n + r.decodedBodySize, 0),
      gzip: scripts.reduce((n, r) => n + r.encodedBodySize, 0),
    };
  }, welcome);

  // Exercise the actual button only on the synthetic export. Block the
  // outbound navigation and never print the OAuth URL or PKCE values.
  if (process.argv.includes('--check-click')) {
    await context.route('https://**/*', route => route.abort());
    const request = page.waitForRequest('https://jien-e2e.supabase.co/auth/v1/authorize*', { timeout: 5000 })
      .then(auth => ({ auth, observed: performance.now() }));
    const start = performance.now();
    const [{ auth, observed }] = await Promise.all([
      request,
      page.getByRole('button', { name: 'Continue with Google', exact: true }).click(),
    ]);
    if (new URL(auth.url()).searchParams.get('provider') !== 'google') throw new Error('Wrong provider');
    metrics.clickToRequest = Math.round(observed - start);
    metrics.clickToAuth = Math.round(performance.now() - start);
  }
  console.log(run, port, JSON.stringify(metrics));
  await context.close();
}
