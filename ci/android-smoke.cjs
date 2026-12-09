const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { appendFile, readFile } = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
const { _android: android, chromium } = require('playwright-core');

const origin = 'http://127.0.0.1:4173';

async function waitForPreview(server) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (server.exitCode !== null) throw Error('Preview server exited before startup.');
    try {
      if ((await fetch(origin)).ok) return;
    } catch { /* The server may still be starting. */ }
    await delay(100);
  }
  throw Error('Preview server did not start.');
}

async function openStudio(device) {
  const context = await device.launchBrowser({ pkg: 'com.android.chrome' });
  context.setDefaultTimeout(45000);
  const page = await context.newPage();
  await page.goto(origin);
  await page.waitForFunction(() =>
    document.querySelector('#offline')?.textContent === 'Offline ready' &&
    navigator.serviceWorker.controller !== null);
  return { context, page };
}

async function exportPhoto(page) {
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 120;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#258da6';
    ctx.fillRect(0, 0, 160, 120);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#files').setInputFiles({
    name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64')
  });
  await page.locator('#process').click();
  const link = page.locator('#results a[download]');
  await link.waitFor();
  const output = await link.evaluate(async a => {
    const blob = await (await fetch(a.href)).blob();
    const image = await createImageBitmap(blob);
    const dimensions = [image.width, image.height];
    image.close();
    return [a.download, blob.type, ...dimensions];
  });
  assert.match(output[0], /_corrected_.+\.jpg$/);
  assert.deepEqual(output.slice(1), ['image/jpeg', 160, 120]);
  console.log('Offline photo correction produced a readable 160 × 120 JPEG.');
}

async function exportVideo(page, seconds) {
  await page.evaluate(() => {
    window.exportStages = [];
    const status = document.querySelector('#videoStatus');
    const observer = new MutationObserver(() => {
      const stage = status.textContent.replace(/Processing frame [0-9]+/, 'Processing frames');
      if (window.exportStages.at(-1) !== stage) window.exportStages.push(stage);
      if (!document.querySelector('#videoFiles').disabled) observer.disconnect();
    });
    observer.observe(status, { childList: true });
  });
  await page.locator('#videoProcess').click();
  await page.waitForFunction(() => !document.querySelector('#videoFiles').disabled,
    undefined, { timeout: 150000 });
  assert.match(await page.locator('#videoStatus').innerText(), /Video complete/, await page.evaluate(() => window.exportStages.join(' → ')));
  assert.match(await page.locator('#videoDetails').innerText(), /AAC audio preserved/);
  await page.waitForFunction(() => document.querySelector('#videoResult').readyState >= 1);
  const duration = await page.locator('#videoResult').evaluate(video => video.duration);
  assert.ok(Math.abs(duration - seconds) < 0.06, 'Unexpected MP4 duration: ' + duration);
  console.log('Offline MP4 export verified: ' + duration.toFixed(2) + ' seconds with AAC.');
  await page.locator('#videoRelease').click();
}

async function report(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, '- ' + line + '\n');
}

async function checkVideo(page, platform) {
  await page.locator('#videoTab').click();
  await page.locator('#videoFiles').setInputFiles({
    name: 'synthetic-motion.mp4', mimeType: 'video/mp4',
    buffer: await readFile('references/synthetic-motion.mp4')
  });
  await page.waitForFunction(() => !document.querySelector('#videoFiles').disabled);
  assert.ok(await page.locator('#videoProcess').isEnabled(), await page.locator('#videoStatus').innerText());
  await exportVideo(page, 3);
  await page.locator('#rangeMode').selectOption('trim');
  await page.locator('#trimStart').fill('0.5');
  await page.locator('#trimEnd').fill('2');
  await exportVideo(page, 1.5);
  await report(platform + " Chrome: full and trimmed MP4 exports passed with AAC.");
}

async function testDesktopVideo() {
  const server = spawn(process.execPath, ['preview.mjs'], { stdio: 'inherit' });
  let browser;
  try {
    await waitForPreview(server);
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage();
    await page.goto(origin);
    await page.waitForFunction(() => document.querySelector('#offline').textContent === 'Offline ready');
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
    await checkVideo(page, 'Desktop');
  } finally {
    server.kill();
    await browser?.close();
  }
}

async function testStudio() {
  const devices = await android.devices({ omitDriverInstall: true });
  assert.equal(devices.length, 1, 'Expected one Android emulator.');
  const device = devices[0];
  android.setDefaultTimeout(60000);
  const server = spawn(process.execPath, ['preview.mjs'], { stdio: 'inherit' });
  let context;
  try {
    await waitForPreview(server);
    const online = await openStudio(device);
    context = online.context;
    const userAgent = await online.page.evaluate(() => navigator.userAgent);
    assert.match(userAgent, /Android/);
    console.log(userAgent);
    const manifest = await online.page.evaluate(async () => {
      const url = document.querySelector('link[rel=manifest]').href;
      return (await fetch(url)).json();
    });
    assert.equal(manifest.display, 'standalone');
    assert.ok(manifest.icons.some(icon => icon.sizes === '512x512'));

    await context.close();
    context = null;
    const stopped = once(server, 'exit');
    server.kill();
    await stopped;
    const offline = await openStudio(device);
    context = offline.context;
    const page = offline.page;
    console.log('Cold launch passed after Chrome restart with the web server stopped.');
    await exportPhoto(page);

    await checkVideo(page, 'Android');
  } finally {
    server.kill();
    try { await context?.close(); } finally { await device.close(); }
  }
}

(process.argv.includes('--desktop-video') ? testDesktopVideo() : testStudio()).catch(error => { console.error(error); process.exitCode = 1; });
