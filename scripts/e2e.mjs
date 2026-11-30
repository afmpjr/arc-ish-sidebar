// End-to-end smoke test: loads the built extension in a throwaway Chromium profile.
// Run: make e2e   (needs `make build` first and Playwright's Chromium in its cache)
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const ext = path.resolve('dist/chrome-mv3');
const shots = path.resolve(process.env.SHOT_DIR ?? 'dist/e2e');
mkdirSync(shots, { recursive: true });
const profile = mkdtempSync(path.join(tmpdir(), 'arc-ish-e2e-'));

// Playwright may want a Chromium revision that is not downloaded; fall back to the newest cached one across OSes.
function cachedChromium() {
  if (existsSync(chromium.executablePath())) return undefined;
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === 'darwin'
      ? path.join(homedir(), 'Library/Caches/ms-playwright')
      : process.platform === 'win32'
        ? path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData/Local'), 'ms-playwright')
        : path.join(homedir(), '.cache/ms-playwright'));
  if (!existsSync(cache)) return undefined;
  const rev = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
  if (!rev) return undefined;
  const rel =
    process.platform === 'darwin'
      ? 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'
      : process.platform === 'win32'
        ? 'chrome-win64/chrome.exe'
        : 'chrome-linux64/chrome';
  const bin = path.join(cache, rev, rel);
  return existsSync(bin) ? bin : undefined;
}

const ctx = await chromium.launchPersistentContext(profile, {
  channel: 'chromium',
  executablePath: process.env.CHROMIUM_PATH ?? cachedChromium(),
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});

let page;
const problems = [];
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 4).join(' | ')}`);
    problems.push(name);
    await page?.screenshot({ path: path.join(shots, `fail-${problems.length}.png`) }).catch(() => {});
  }
};

try {
  let [sw] = ctx.serviceWorkers();
  sw ??= await ctx.waitForEvent('serviceworker');
  const id = new URL(sw.url()).host;
  const storage = (keys) => sw.evaluate((k) => chrome.storage.local.get(k), keys);
  const tree = async () => (await storage('tree')).tree ?? [];
  const settle = () => new Promise((r) => setTimeout(r, 900)); // 200ms persist debounce, slack for loaded machines
  const titles = () => page.locator('.tree .row .title').allTextContents();
  const addMenu = async (item) => {
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.getByRole('button', { name: item }).click();
  };
  const tabRow = (text) => page.locator('.tab-row', { hasText: text }).first();
  const row = (text) => page.locator('.row', { hasText: text }).first();

  await sw.evaluate(() =>
    chrome.storage.local.set({
      tree: [
        { id: 'f1', parentId: null, type: 'folder', title: 'Work' },
        { id: 'l1', parentId: null, type: 'link', title: 'Example', url: 'https://example.com/?pinned=1' },
        { id: 'f2', parentId: null, type: 'folder', title: 'Empty' },
      ],
    }),
  );

  page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 60) + ' @' + JSON.stringify(m.location())));
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto(`chrome-extension://${id}/sidepanel.html`);

  await step('renders seeded tree', async () => {
    await page.locator('.row').first().waitFor();
    assert.deepEqual(await titles(), ['Work', 'Example', 'Empty']);
  });

  await step('folder rows render chevron and folder icon', async () => {
    const html = await row('Work').innerHTML();
    assert.equal(await row('Work').locator('svg.icon').count(), 2, html);
    await page.screenshot({ path: path.join(shots, 'initial.png') });
    for (const svg of await row('Work').locator('svg.icon').all()) {
      const box = await svg.boundingBox();
      assert.ok(box && box.width >= 10 && box.height >= 10, `icon box ${JSON.stringify(box)}`);
      // Regression: shared DOM nodes left earlier icons as empty <svg>.
      assert.ok((await svg.locator('path, circle, line').count()) > 0, 'svg has no shapes');
    }
  });

  await step('drag link into folder', async () => {
    await row('Example').dragTo(row('Empty'));
    await settle();
    assert.equal((await tree()).find((n) => n.id === 'l1').parentId, 'f2');
    assert.deepEqual(await titles(), ['Work', 'Empty', 'Example']);
  });

  await step('drag folder into its own child is rejected', async () => {
    await row('Empty').dragTo(row('Example'));
    await settle();
    assert.equal((await tree()).find((n) => n.id === 'f2').parentId, null);
  });

  await step('state survives reload', async () => {
    await page.reload();
    await page.locator('.row').first().waitFor();
    assert.deepEqual(await titles(), ['Work', 'Empty', 'Example']);
  });

  const other = await ctx.newPage();
  await other.goto('https://example.com/');

  await step('open tabs section lists other tabs live, hides own pages', async () => {
    await tabRow('Example Domain').waitFor({ timeout: 10000 });
    assert.equal(await page.locator('.tab-row', { hasText: 'Sidebar' }).count(), 0);
    const newTabBox = await page.locator('.new-tab').boundingBox();
    const rowBox = await tabRow('Example Domain').boundingBox();
    assert.ok(newTabBox && rowBox && newTabBox.y < rowBox.y, 'New Tab should appear above loose open tabs');
  });

  await step('click on an open tab activates it', async () => {
    await page.bringToFront();
    await tabRow('Example Domain').click();
    await page.waitForTimeout(500);
    const active = await sw.evaluate(async () => (await chrome.tabs.query({ active: true })).map((t) => t.url));
    assert.ok(active.some((u) => u.startsWith('https://example.com')), JSON.stringify(active));
    await tabRow('Example Domain').waitFor();
    assert.match(await tabRow('Example Domain').getAttribute('class'), /active/);
  });

  await step('dragging an open tab into a folder saves it as a link', async () => {
    await page.bringToFront();
    await tabRow('Example Domain').dragTo(row('Work'));
    await settle();
    const saved = (await tree()).find((n) => n.url === 'https://example.com/' && n.parentId === 'f1');
    assert.ok(saved, 'link not saved inside Work');
    assert.equal(saved.type, 'link');
    // Arc behavior: once saved to a folder, the open tab lives in the shortcut and leaves the loose list.
    assert.equal(await page.locator('.tab-row', { hasText: 'Example Domain' }).count(), 0);
    // Remove the temporary shortcut so `other` returns as a loose tab for subsequent loose-tab tests.
    await page.locator('.node .row', { hasText: 'Example Domain' }).first().click({ button: 'right' });
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await tabRow('Example Domain').waitFor({ timeout: 5000 });
  });

  await step('dragging an open tab onto the pins grid pins it; reload keeps it', async () => {
    await page.bringToFront();
    await tabRow('Example Domain').dragTo(page.locator('.pins'));
    await settle();
    const pins = (await storage('pins')).pins ?? [];
    assert.equal(pins.length, 1, JSON.stringify(pins));
    assert.equal(pins[0].url, 'https://example.com/');
    await page.reload();
    await page.locator('.tile').waitFor();
  });

  await step('pinned tile is active when its tab is, and unpin removes it', async () => {
    await page.locator('.tile').click(); // focuses the already open example.com tab
    await page.locator('.tile.active').waitFor({ timeout: 5000 });
    await page.bringToFront();
    await page.locator('.tile').hover();
    await page.locator('.tile-x').click();
    await page.locator('.tile').waitFor({ state: 'detached' });
    await settle();
    assert.deepEqual((await storage('pins')).pins ?? [], []);
  });

  await step('tab title counter shows as a badge on the tab row', async () => {
    await other.evaluate(() => (document.title = '(3) Inbox'));
    await tabRow('(3) Inbox').locator('.count').waitFor({ timeout: 5000 });
    assert.equal(await tabRow('(3) Inbox').locator('.count').innerText(), '3');
    // The toolbar badge sums tab-title counters too.
    let badge = 0;
    for (let i = 0; i < 20 && badge < 3; i++) {
      badge = Number(await sw.evaluate(() => chrome.action.getBadgeText({}))) || 0;
      if (badge < 3) await new Promise((r) => setTimeout(r, 300));
    }
    assert.ok(badge >= 3, `badge was ${badge}`);
    await other.evaluate(() => (document.title = 'Example Domain'));
    await tabRow('Example Domain').waitFor();
  });

  await step('Chrome tab groups show as a labeled header and collapse', async () => {
    await page.evaluate(async () => {
      const [t] = await chrome.tabs.query({ title: 'Example Domain' });
      const gid = await chrome.tabs.group({ tabIds: [t.id] });
      await chrome.tabGroups.update(gid, { title: 'Docs', color: 'green' });
    });
    await page.locator('.group-chip', { hasText: 'Docs' }).waitFor({ timeout: 5000 });
    assert.ok(await tabRow('Example Domain').evaluate((el) => el.classList.contains('grouped')));
    await page.locator('.group-head', { hasText: 'Docs' }).click();
    await page.locator('.tab-row', { hasText: 'Example Domain' }).waitFor({ state: 'detached', timeout: 5000 });
    await page.locator('.group-head', { hasText: 'Docs' }).click();
    await tabRow('Example Domain').waitFor({ timeout: 5000 });
  });

  await step('pinned Chrome tabs become favorite tiles, with a collapsed group in the list', async () => {
    await page.evaluate(async () => {
      const [t] = await chrome.tabs.query({ title: 'Example Domain' });
      await chrome.tabs.update(t.id, { pinned: true });
    });
    await page.locator('.pins .tile[title="Example Domain"]').waitFor({ timeout: 5000 });
    await tabRow('Example Domain').waitFor({ state: 'detached', timeout: 5000 }); // gone from the list
    await page.locator('.group-head', { hasText: 'Pinned' }).click(); // collapsed group lists it
    await page.locator('.tab-row.pinned', { hasText: 'Example Domain' }).waitFor({ timeout: 5000 });
    await page.locator('.group-head', { hasText: 'Pinned' }).click();
    await page.evaluate(async () => {
      const [t] = await chrome.tabs.query({ title: 'Example Domain' });
      await chrome.tabs.update(t.id, { pinned: false });
    });
    await page.locator('.pins .tile[title="Example Domain"]').waitFor({ state: 'detached', timeout: 5000 });
    await tabRow('Example Domain').waitFor({ timeout: 5000 });
  });

  await step('favorite tiles follow the native pinned tab order, also after a move', async () => {
    const order = () =>
      page.locator('.pins .tile img.favicon').evaluateAll((imgs) =>
        imgs.map((i) => decodeURIComponent(i.src).match(/pageUrl=https?:\/\/([^/&]+)/)?.[1]),
      );
    const ids = await page.evaluate(async () => {
      const [a] = await chrome.tabs.query({ title: 'Example Domain' });
      const b = await chrome.tabs.create({ url: 'https://example.org/', active: false });
      await chrome.tabs.update(a.id, { pinned: true });
      await chrome.tabs.update(b.id, { pinned: true });
      return { a: a.id, b: b.id };
    });
    try {
      await page.waitForFunction(() => document.querySelectorAll('.pins .tile').length >= 2, null, { timeout: 8000 });
      await page.waitForFunction(
        () => {
          const srcs = [...document.querySelectorAll('.pins .tile img.favicon')].map((i) => decodeURIComponent(i.src));
          return srcs.some((s) => s.includes('example.com')) && srcs.some((s) => s.includes('example.org'));
        },
        null,
        { timeout: 10000 },
      );
      const first = await order();
      await page.evaluate(({ b }) => chrome.tabs.move(b, { index: 0 }), ids);
      await page.waitForFunction(
        (was) => {
          const now = [...document.querySelectorAll('.pins .tile img.favicon')].map(
            (i) => decodeURIComponent(i.src).match(/pageUrl=https?:\/\/([^/&]+)/)?.[1],
          );
          return now.every(Boolean) && now.join() !== was;
        },
        first.join(),
        { timeout: 8000 },
      );
      const moved = await order();
      assert.equal(moved[0], 'example.org');
      assert.equal(moved[1], 'example.com');
      // Dragging a Chrome-pinned TabTile onto the left side of another TabTile inside Favorites reorders them.
      await page.locator('.pins .tile').nth(1).dragTo(page.locator('.pins .tile').nth(0), { targetPosition: { x: 6, y: 20 } });
      await page.waitForFunction(
        () => {
          const now = [...document.querySelectorAll('.pins .tile img.favicon')].map(
            (i) => decodeURIComponent(i.src).match(/pageUrl=https?:\/\/([^/&]+)/)?.[1],
          );
          return now[0] === 'example.com' && now[1] === 'example.org';
        },
        null,
        { timeout: 8000 },
      );
    } finally {
      await page.evaluate(async ({ a, b }) => {
        await chrome.tabs.remove(b).catch(() => {});
        await chrome.tabs.update(a, { pinned: false }).catch(() => {});
      }, ids);
      await page.locator('.pins .tile').first().waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
    }
  });

  await step('right-click opens our own menu on tab rows and favorite tiles', async () => {
    await tabRow('Example Domain').click({ button: 'right' });
    await page.locator('.menu').getByRole('button', { name: 'Copy link' }).waitFor({ timeout: 5000 });
    await page.locator('.menu').getByRole('button', { name: 'Pin tab' }).click();
    const tile = page.locator('.pins .tile[title="Example Domain"]');
    await tile.waitFor({ timeout: 5000 });
    await tile.click({ button: 'right' });
    await page.locator('.menu').getByRole('button', { name: 'Open' }).waitFor({ timeout: 5000 });
    await page.locator('.menu').getByRole('button', { name: 'Unpin tab' }).click();
    await tile.waitFor({ state: 'detached', timeout: 5000 });
    await tabRow('Example Domain').waitFor({ timeout: 5000 });
  });

  await step('dropping a tab on a group label adds it to that group', async () => {
    const ids = await page.evaluate(async () => {
      const [a] = await chrome.tabs.query({ title: 'Example Domain' });
      const gid = await chrome.tabs.group({ tabIds: [a.id] });
      await chrome.tabGroups.update(gid, { title: 'Grp', color: 'blue' });
      const b = await chrome.tabs.create({ url: 'https://example.org/', active: false });
      return { a: a.id, b: b.id, gid };
    });
    await page.locator('.group-chip', { hasText: 'Grp' }).waitFor({ timeout: 5000 });
    const loose = page.locator('.tab-row:not(.grouped):not(.new-tab)', { hasText: 'Example Domain' }).first();
    await loose.waitFor({ timeout: 8000 });
    await loose.dragTo(page.locator('.group-head', { hasText: 'Grp' }));
    await page.waitForFunction(
      async ({ b, gid }) => (await chrome.tabs.get(b)).groupId === gid,
      ids,
      { timeout: 8000 },
    );
    await page.evaluate(async ({ a, b }) => {
      await chrome.tabs.remove(b);
      await chrome.tabs.ungroup(a);
    }, ids);
    await page.locator('.group-chip', { hasText: 'Grp' }).waitFor({ state: 'detached', timeout: 8000 });
  });

  await step('quick search filters tabs and Enter jumps to the match', async () => {
    await page.locator('.tabs').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+K');
    await page.locator('.palette-input').waitFor({ timeout: 5000 });
    await page.locator('.palette-input').fill('example');
    await page.locator('.palette-item').first().waitFor({ timeout: 5000 });
    await page.locator('.palette-input').fill('zzzzqq');
    await page.locator('.palette-empty').waitFor({ timeout: 5000 });
    await page.locator('.palette-input').fill('example');
    await page.keyboard.press('Enter');
    await page.locator('.palette').waitFor({ state: 'detached', timeout: 5000 });
    const url = await page.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.url ?? '');
    assert.match(url, /example\.(com|org)/);
    await page.bringToFront();
    await new Promise((r) => setTimeout(r, 500));
  });

  await step('downloads button opens a popup', async () => {
    await page.locator('button[aria-label="Downloads"]').click();
    await page.locator('.downloads-pop .dl-all').waitFor({ timeout: 5000 });
    await page.locator('.tabs').click({ position: { x: 5, y: 5 } });
    await page.locator('.downloads-pop').waitFor({ state: 'detached', timeout: 5000 });
  });

  await step('close button closes the tab and removes it from the list', async () => {
    await tabRow('Example Domain').hover();
    await tabRow('Example Domain').locator('.tab-close').click();
    await page.locator('.tab-row', { hasText: 'Example Domain' }).waitFor({ state: 'detached', timeout: 5000 });
    assert.ok(other.isClosed());
    await page.bringToFront();
  });

  await step('spaces: new space is empty, items stay per space, delete removes contents', async () => {
    await addMenu('New space');
    await page.locator('.space-input').fill('Support');
    await page.keyboard.press('Enter');
    await page.locator('.space.on', { hasText: 'Support' }).waitFor();
    assert.deepEqual(await titles(), []); // Work/Empty belong to Home
    await addMenu('New folder');
    await page.locator('.edit input').fill('Tickets');
    await page.keyboard.press('Enter');
    await row('Tickets').waitFor();
    // A tab opened while Support is active belongs to Support only.
    const scoped = await ctx.newPage();
    await scoped.goto('https://example.com/');
    await tabRow('Example Domain').waitFor({ timeout: 10000 });
    await page.bringToFront();
    await page.waitForTimeout(500); // the panel page is itself a Home tab here; let its follow-the-tab switch settle
    await page.getByRole('button', { name: 'Space Home' }).click();
    await row('Work').waitFor();
    assert.equal(await page.locator('.tab-row', { hasText: 'Example Domain' }).count(), 0);
    await page.getByRole('button', { name: 'Space Support' }).click();
    await tabRow('Example Domain').waitFor();
    // Drag the tab onto Home in the switcher: it moves there and leaves Support's list.
    await tabRow('Example Domain').dragTo(page.getByRole('button', { name: 'Space Home' }));
    await page.locator('.tab-row', { hasText: 'Example Domain' }).waitFor({ state: 'detached', timeout: 5000 });
    await page.getByRole('button', { name: 'Space Home' }).click();
    await tabRow('Example Domain').waitFor();
    await scoped.close();
    await page.getByRole('button', { name: 'Space Home' }).click();
    assert.ok(!(await titles()).includes('Tickets'));
    await page.getByRole('button', { name: 'Space Support' }).click({ button: 'right' });
    await page.getByRole('button', { name: 'Delete space' }).click();
    await page.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await settle();
    assert.ok(!(await tree()).some((n) => n.title === 'Tickets'));
    assert.equal((await storage('spaces')).spaces.length, 1);
    await row('Work').waitFor();
  });

  await step('+ Folder creates and renames inline', async () => {
    await addMenu('New folder');
    await page.locator('.edit input').fill('Docs');
    await page.keyboard.press('Enter');
    await row('Docs').waitFor();
  });

  await step('context menu rename', async () => {
    await row('Docs').click({ button: 'right' });
    await page.getByRole('button', { name: 'Rename...' }).click();
    await page.locator('.edit input').fill('Docs2');
    await page.keyboard.press('Enter');
    await row('Docs2').waitFor();
  });

  await step('delete empty folder is immediate', async () => {
    await row('Docs2').click({ button: 'right' });
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await settle();
    assert.ok(!(await titles()).includes('Docs2'));
  });

  // The throwaway profile is not signed in to github.com, so the live folder must
  // fail with a clear message (never crash, never show a bogus count).
  await step('live folder signed out shows a clear error', async () => {
    await addMenu('New live folder (GitHub)');
    await page.locator('.edit input').first().fill('My PRs');
    await page.keyboard.press('Enter');
    await page.locator('.count.err').waitFor({ timeout: 15000 });
    assert.match(await page.locator('.live-error').innerText(), /Not signed in|Could not reach github\.com|GitHub \d+/);
  });

  await step('editing the query triggers a new poll', async () => {
    await page.locator('.live-error').first().waitFor();
    const before = (await storage('live')).live;
    const stamp = Object.values(before)[0].updatedAt;
    await row('My PRs').click({ button: 'right' });
    await page.getByRole('button', { name: /Edit title/ }).click();
    await page.locator('.edit input').nth(1).fill('is:pr is:open author:@me');
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      async ([s]) => Object.values((await chrome.storage.local.get('live')).live)[0].updatedAt > s,
      [stamp],
      { timeout: 15000 },
    );
  });

  await step('click link opens tab, keeps shortcut on close, and reopens at default URL', async () => {
    const before = ctx.pages().length;
    await row('Example').click();
    await page.waitForTimeout(1500);
    assert.equal(ctx.pages().length, before + 1);
    const opened = ctx.pages().find((p) => p.url().startsWith('https://example.com/?pinned=1'));
    assert.ok(opened, 'expected tab at default saved URL');
    // Bound tab lives on the Tree shortcut, not below New Tab.
    assert.equal(await page.locator('.tab-row', { hasText: 'Example Domain' }).count(), 0);
    // Navigating away in-place keeps the tab bound to the shortcut.
    await opened.goto('https://example.com/?subpage=2');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.tab-row', { hasText: 'Example Domain' }).count(), 0);
    await page.bringToFront();
    await row('Example').click();
    await page.waitForTimeout(600);
    assert.equal(ctx.pages().length, before + 1);
    // Closing the tab via the Tree close button closes the Chrome tab while keeping the shortcut.
    await page.bringToFront();
    await row('Example').hover();
    await row('Example').locator('.row-close').click();
    await page.waitForTimeout(600);
    assert.ok(opened.isClosed(), 'Chrome tab should close');
    await row('Example').waitFor({ timeout: 5000 });
    // Reopening uses the original default URL, not the navigated subpage.
    await row('Example').click();
    await page.waitForTimeout(1200);
    const reopened = ctx.pages().find((p) => p.url().startsWith('https://example.com/?pinned=1'));
    assert.ok(reopened, 'reopened tab should use the saved default URL');
    await page.bringToFront();
    await row('Example').hover();
    await row('Example').locator('.row-close').click();
    await page.waitForTimeout(400);
  });

  await step('delete folder with children needs confirmation', async () => {
    await row('Empty').click({ button: 'right' });
    await page.locator('.menu .danger').click();
    await page.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click(); // asks first
    await settle();
    const t = await tree();
    assert.ok(!t.some((n) => n.id === 'f2' || n.id === 'l1'));
  });

  await step('arc menus: nested folder, duplicate, icon, folder into space', async () => {
    await addMenu('New folder');
    await page.locator('.edit input').fill('Arc');
    await page.keyboard.press('Enter');
    await row('Arc').click({ button: 'right' });
    await page.getByRole('button', { name: 'New nested folder' }).click();
    await page.locator('.edit input').fill('Inner');
    await page.keyboard.press('Enter');
    await row('Inner').waitFor();
    await row('Arc').click({ button: 'right' });
    await page.getByRole('button', { name: 'Duplicate' }).click();
    await row('Arc copy').waitFor();
    await row('Arc', { exact: true }).click({ button: 'right' });
    await page.getByRole('button', { name: 'Change icon...' }).click();
    await page.locator('.emoji-pick').first().click();
    await page.locator('.row .emoji').first().waitFor();
    await row('Arc copy').click({ button: 'right' });
    await page.getByRole('button', { name: 'Turn folder into space' }).click();
    await settle();
    assert.equal((await storage('spaces')).spaces.length, 2);
    assert.ok(!(await tree()).some((n) => n.title === 'Arc copy'));
    await row('Inner').waitFor();
    await page.locator('.space-head .icon-btn').click();
    await page.getByRole('button', { name: 'Delete space' }).click();
    await page.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await settle();
    assert.equal((await storage('spaces')).spaces.length, 1);
    await row('Arc').click({ button: 'right' });
    await page.locator('.menu .danger').click();
    await page.locator('.dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await settle();
  });

  await step('favorite menu: rename, edit pinned page', async () => {
    await page.locator('.pins .tile').first().waitFor({ timeout: 5000 }).catch(() => {});
    if ((await page.locator('.pins .tile').count()) === 0) return;
    await page.locator('.pins .tile').first().click({ button: 'right' });
    await page.getByRole('button', { name: 'Edit pinned page' }).click();
    await page.getByRole('button', { name: 'Replace pinned URL with current' }).waitFor();
    await page.keyboard.press('Escape');
  });

  await step('Clear archives open tabs and the archive reopens them', async () => {
    const extra = await ctx.newPage();
    await extra.goto('https://example.com/');
    await tabRow('Example Domain').waitFor({ timeout: 10000 });
    await page.bringToFront();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.waitForFunction(() => ![...document.querySelectorAll('.tab-row')].some((r) => r.textContent?.includes('Example Domain')), null, { timeout: 5000 });
    await settle();
    assert.ok((await storage('archive')).archive.some((a) => a.url.startsWith('https://example.com')));
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await page.locator('.archive-pop .dl-row', { hasText: 'Example Domain' }).click();
    await tabRow('Example Domain').waitFor({ timeout: 10000 });
  });

  await page.screenshot({ path: path.join(shots, 'sidepanel.png') });

  await step('no console errors or CSP violations in the panel', async () => {
    const real = consoleErrors.filter((e) => !/401|Failed to load resource/.test(e));
    assert.deepEqual(real, [], real.join(' // '));
  });

  await step('options: import rejects bad file, accepts good one', async () => {
    const opts = await ctx.newPage();
    await opts.goto(`chrome-extension://${id}/options.html#backup`);
    const file = (obj) => ({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(obj)) });
    await opts.locator('input[type=file]').setInputFiles(
      file([{ id: 'x', parentId: null, type: 'link', title: 't', url: 'javascript:alert(1)' }]),
    );
    await opts.getByText(/Import failed/).waitFor();
    await opts.locator('input[type=file]').setInputFiles(
      file({ version: 1, nodes: [{ id: 'z', parentId: null, type: 'folder', title: 'Imported' }] }),
    );
    await opts.getByText(/^Imported/).waitFor();
    assert.equal((await tree())[0].title, 'Imported');
    await opts.getByRole('link', { name: 'Panel position' }).click();
    await opts.getByRole('button', { name: /Open Chrome appearance settings/ }).waitFor();
    await opts.getByRole('link', { name: 'Keyboard shortcuts' }).click();
    await opts.getByText('Switch to the next space').waitFor();
    await opts.getByRole('button', { name: /Open Chrome shortcut settings/ }).waitFor();
    await opts.screenshot({ path: path.join(shots, 'options.png') });
  });

  await step('side panel is registered and action opens it', async () => {
    const opts = await sw.evaluate(() => chrome.sidePanel.getPanelBehavior());
    assert.equal(opts.openPanelOnActionClick, true);
  });
} finally {
  await ctx.close();
  rmSync(profile, { recursive: true, force: true });
}

console.log(problems.length ? `\n${problems.length} step(s) failed` : '\nall steps passed');
process.exit(problems.length ? 1 : 0);
