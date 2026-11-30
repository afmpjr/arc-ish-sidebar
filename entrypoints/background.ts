import { liveSignature, pollAll, updateBadge } from '@/lib/poll';
import { stepSpace } from '@/lib/spaces';
import { activeSpaceItem, paletteItem, spacesItem, tabSpacesItem, updateBoundTabs, updateTabSpaces, treeItem, urlSpacesItem } from '@/lib/storage';
import { restoreSpaces, snapshotUrlSpaces } from '@/lib/tabspaces';

export default defineBackground(() => {
  browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

  const ensureAlarm = () => browser.alarms.create('poll', { delayInMinutes: 0.1, periodInMinutes: 2 });
  browser.runtime.onInstalled.addListener((details) => {
    ensureAlarm();
    // First install: show the extension's own settings (usage, shortcuts, how to move the panel to the left).
    if (details.reason === 'install') void browser.runtime.openOptionsPage();
  });
  browser.runtime.onStartup.addListener(ensureAlarm);

  // ---- tabs keep their space across browser restarts -------------------
  // Tab ids change on restart, so the layout is saved by page url and handed back on boot.
  let restored = false;
  // Private windows never reach storage: their urls would outlive the session.
  const notIncognito = <T extends { incognito?: boolean }>(list: T[]) => list.filter((t) => !t.incognito);
  const tabUrl = (t: { url?: string; pendingUrl?: string }) => t.url || t.pendingUrl || '';

  const restoreTabSpaces = async () => {
    try {
      if (Object.keys(await tabSpacesItem.getValue()).length > 0) return; // worker woke up mid-session
      await new Promise((r) => setTimeout(r, 1500)); // let Chrome finish restoring its tabs
      const [tabs, saved, spaces] = await Promise.all([
        browser.tabs.query({}).then(notIncognito),
        urlSpacesItem.getValue(),
        spacesItem.getValue(),
      ]);
      const found = restoreSpaces(
        tabs.filter((t) => t.id != null).map((t) => ({ id: t.id!, url: tabUrl(t) })),
        saved,
        new Set(spaces.map((x) => x.id)),
      );
      if (Object.keys(found).length > 0) {
        await updateTabSpaces((map) => Object.assign(map, found));
      }
    } finally {
      restored = true;
      scheduleSnapshot();
    }
  };

  let snapTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleSnapshot = () => {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(async () => {
      if (!restored) return; // never overwrite the saved layout before it was applied
      const [tabs, map, spaces] = await Promise.all([browser.tabs.query({}).then(notIncognito), tabSpacesItem.getValue(), spacesItem.getValue()]);
      const home = spaces[0]?.id ?? 'home';
      const next = snapshotUrlSpaces(tabs.map((t) => ({ url: tabUrl(t), spaceId: map[String(t.id)] ?? home })));
      if (JSON.stringify(next) !== JSON.stringify(await urlSpacesItem.getValue())) await urlSpacesItem.setValue(next);
    }, 1000);
  };
  tabSpacesItem.watch(scheduleSnapshot);

  // The toolbar badge also sums the unread counters in tab titles.
  let badgeTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleBadge = () => {
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => void updateBadge(), 500);
  };

  // Single event dispatchers per browser event (EDD).
  browser.tabs.onUpdated.addListener((_id, change, tab) => {
    if (change.url !== undefined && !tab.incognito) scheduleSnapshot();
    if (change.title !== undefined && !tab.incognito) scheduleBadge();
  });
  browser.tabs.onMoved.addListener(scheduleSnapshot);
  // A tab belongs to the space that was active when it was opened (incognito tabs never hit storage).
  browser.tabs.onCreated.addListener((tab) => {
    if (tab.incognito) return;
    scheduleBadge();
    if (tab.id == null) return;
    const id = String(tab.id);
    void activeSpaceItem.getValue().then((sp) =>
      updateTabSpaces((map) => {
        map[id] = sp;
      }),
    );
  });
  // Not calling scheduleSnapshot on removal: closing the browser removes every tab and must not wipe the saved layout.
  browser.tabs.onRemoved.addListener((id) => {
    scheduleBadge();
    const key = String(id);
    void updateTabSpaces((map) => {
      if (!(key in map)) return false;
      delete map[key];
    });
    void updateBoundTabs((map) => {
      if (!(key in map)) return false;
      delete map[key];
    });
  });

  void restoreTabSpaces();
  scheduleBadge();

  // Keyboard shortcuts. The panel follows because it watches activeSpace in storage.
  browser.commands.onCommand.addListener(async (command, tab) => {
    if (command === 'quick-search') {
      // Opening the panel needs the user gesture, so it comes before any await.
      const opened = tab?.windowId != null ? browser.sidePanel.open({ windowId: tab.windowId }) : Promise.resolve();
      await opened.catch(() => {});
      await paletteItem.setValue(Date.now());
      return;
    }
    if (command !== 'next-space' && command !== 'prev-space' && command !== 'move-tab-next-space') return;
    const spaces = await spacesItem.getValue();
    if (spaces.length < 2) return;
    const target = stepSpace(spaces, await activeSpaceItem.getValue(), command === 'prev-space' ? -1 : 1);
    if (command === 'move-tab-next-space') {
      const [active] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      if (active?.id == null || active.incognito) return;
      const key = String(active.id);
      await updateTabSpaces((map) => {
        map[key] = target;
      });
    }
    await activeSpaceItem.setValue(target);
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'poll') void pollAll();
  });

  // Re-poll right away when a live folder is created or its query changes.
  treeItem.watch((next, prev) => {
    if (liveSignature(next) !== liveSignature(prev)) void pollAll();
  });
});
