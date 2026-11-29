// Prints which suggested shortcuts Chromium actually assigned (empty = rejected or reserved).
// Run: node scripts/probe-commands.mjs   (needs a build)
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

function cachedChromium() {
  if (existsSync(chromium.executablePath())) return undefined;
  const cache = path.join(homedir(), 'Library/Caches/ms-playwright');
  const rev = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
  return rev && path.join(cache, rev, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
}

const ext = path.resolve('.output/chrome-mv3');
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'arc-ish-probe-')), {
  channel: 'chromium',
  executablePath: process.env.CHROMIUM_PATH ?? cachedChromium(),
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
sw ??= await ctx.waitForEvent('serviceworker');
console.log(JSON.stringify(await sw.evaluate(() => chrome.commands.getAll()), null, 1));
await ctx.close();
