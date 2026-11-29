// Screenshot of one options section. Run: node scripts/shot-options.mjs shortcuts out.png
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const [section = 'shortcuts', out = '.output/options.png'] = process.argv.slice(2);
const ext = path.resolve('.output/chrome-mv3');
function cachedChromium() {
  if (existsSync(chromium.executablePath())) return undefined;
  const cache = path.join(homedir(), 'Library/Caches/ms-playwright');
  const rev = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
  return rev && path.join(cache, rev, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
}
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'arc-ish-shot-')), {
  channel: 'chromium',
  executablePath: process.env.CHROMIUM_PATH ?? cachedChromium(),
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
sw ??= await ctx.waitForEvent('serviceworker');
const id = new URL(sw.url()).host;
const page = await ctx.newPage();
await page.setViewportSize({ width: 1100, height: 1400 });
await page.goto(`chrome-extension://${id}/options.html#${section}`);
await page.waitForSelector('.card');
await page.screenshot({ path: out, fullPage: true });
await ctx.close();
