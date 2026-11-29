// Prints the urls of tabs open right after a first install. Run: node scripts/probe-install.mjs (needs a build)
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const ext = path.resolve('.output/chrome-mv3');
function cachedChromium() {
  if (existsSync(chromium.executablePath())) return undefined;
  const cache = path.join(homedir(), 'Library/Caches/ms-playwright');
  const rev = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
  return rev && path.join(cache, rev, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
}
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'arc-ish-inst-')), {
  channel: 'chromium',
  executablePath: process.env.CHROMIUM_PATH ?? cachedChromium(),
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
await new Promise((r) => setTimeout(r, 3000));
console.log(ctx.pages().map((p) => p.url()));
await ctx.close();
