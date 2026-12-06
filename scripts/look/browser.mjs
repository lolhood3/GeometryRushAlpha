/**
 * What the look scripts share: finding a browser, opening the look room (`?look`), and reading pictures.
 * The look room is the same page a person opens on a device; these scripts only press its buttons.
 */
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}
export const flag = (name) => process.argv.includes(`--${name}`);

function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const found = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => existsSync(p));
  if (!found) throw new Error('No Chrome or Chromium found. Point CHROME_PATH at one.');
  return found;
}

export async function open(url, width = 1366, height = 768) {
  const browser = await puppeteer.launch({
    executablePath: chromePath(), headless: 'shell', protocolTimeout: 600000,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio', '--hide-scrollbars', '--no-sandbox',
      ...(process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(' ').filter(Boolean) : [])],
  });
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
  if (url) {
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__look, { timeout: 120000 });
    await sleep(1200);
    await page.evaluate(() => {
      document.getElementById('look').classList.add('is-shut');
      document.getElementById('look-toggle').style.display = 'none';
      window.__look.game.setGoverning(false);
    });
  }
  return { browser, page, logs };
}

/** The canvas as it stands, as RGBA bytes: read in the page from a screenshot, so that it is what a person would see. */
export async function pixels(page) {
  const png = await page.screenshot({ type: 'png', encoding: 'base64' });
  const { w, h, data } = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let s = '';
    for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode.apply(null, d.subarray(i, i + 32768));
    return { w: c.width, h: c.height, data: btoa(s) };
  }, png);
  return { w, h, data: Buffer.from(data, 'base64'), png: Buffer.from(png, 'base64') };
}

const lin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
/** Relative luminance of the pixel at (x, y), 0..1. */
export function luminance(img, x, y) {
  const xi = Math.max(0, Math.min(img.w - 1, Math.round(x))), yi = Math.max(0, Math.min(img.h - 1, Math.round(y)));
  const i = (yi * img.w + xi) * 4;
  return 0.2126 * lin(img.data[i]) + 0.7152 * lin(img.data[i + 1]) + 0.0722 * lin(img.data[i + 2]);
}
