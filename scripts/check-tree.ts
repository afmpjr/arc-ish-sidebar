// Sanity checks for lib/tree.ts. Run: pnpm check:tree
import assert from 'node:assert/strict';
import { titleCount } from '../lib/badge';
import { stepSpace } from '../lib/spaces';
import { cleanIcon, collectLinks, dropUnknownSpaces, duplicateNode, liftChildren, moveNode, parseImport, parsePins, parseSpaces, removeNode } from '../lib/tree';
import type { TreeNode } from '../lib/types';

const n = (id: string, parentId: string | null, type: TreeNode['type'], extra: Partial<TreeNode> = {}): TreeNode => ({
  id, parentId, type, title: id, ...extra,
});
const ids = (nodes: TreeNode[], parent: string | null) => nodes.filter((x) => x.parentId === parent).map((x) => x.id);

const base = [
  n('A', null, 'folder'),
  n('a1', 'A', 'link', { url: 'https://a.test/1' }),
  n('B', null, 'folder', { collapsed: true }),
  n('b1', 'B', 'link', { url: 'https://b.test/1' }),
  n('L', null, 'live', { query: 'is:pr' }),
];

// inside: moves into folder and expands it
let r = moveNode(base, 'a1', 'B', 'inside');
assert.deepEqual(ids(r, 'B'), ['b1', 'a1']);
assert.equal(r.find((x) => x.id === 'B')?.collapsed, false);

// before/after among siblings
r = moveNode(base, 'L', 'A', 'before');
assert.deepEqual(ids(r, null), ['L', 'A', 'B']);
r = moveNode(base, 'A', 'B', 'after');
assert.deepEqual(ids(r, null), ['B', 'A', 'L']);

// cannot drop a folder into its own subtree
assert.equal(moveNode(base, 'A', 'a1', 'inside'), base);
// 'inside' on a non-folder degrades to 'after' (same parent)
r = moveNode(base, 'b1', 'a1', 'inside');
assert.deepEqual(ids(r, 'A'), ['a1', 'b1']);

// removal drops the whole subtree
assert.deepEqual(removeNode(base, 'A').map((x) => x.id), ['B', 'b1', 'L']);

// links
assert.deepEqual(collectLinks(base, 'A', {}), ['https://a.test/1']);
assert.deepEqual(
  collectLinks(base, 'L', { L: { count: 1, updatedAt: 0, items: [{ title: 't', url: 'https://github.com/o/r/pull/1', repo: 'o/r', number: 1 }] } }),
  ['https://github.com/o/r/pull/1'],
);

// import validation
assert.equal(parseImport({ version: 1, nodes: base }).length, 5);
assert.throws(() => parseImport([{ id: 'x', parentId: null, type: 'link', title: 't', url: 'javascript:alert(1)' }]));
assert.throws(() => parseImport([n('x', 'y', 'folder'), n('y', 'x', 'folder')]), /Cycle/);
assert.throws(() => parseImport([n('x', 'missing', 'folder')]));

for (const [title, want] of [
  ['(1) WhatsApp', 1],
  ['(12) Inbox - a@b.c', 12],
  ['Inbox (7) - a@b.c - Gmail', 7],
  ['proj-scripts (Canal) - AFMPJR - 4 novos itens - Slack', 4],
  ['eDesk (29) - DAS-18922 - Report extracts | Date form', 29],
  ['eDesk (21)', 21],
  ['Inbox - Antonio Francisco - Outlook', 0],
  ['Systems (2) draft - Google Docs', 0],
  ['Google Calendar - 2026', 0],
] as const) assert.equal(titleCount(title), want, title);

const sp = ['a', 'b', 'c'].map((id) => ({ id, name: id, color: '#000' }));
assert.equal(stepSpace(sp, 'a', 1), 'b');
assert.equal(stepSpace(sp, 'c', 1), 'a');
assert.equal(stepSpace(sp, 'a', -1), 'c');
assert.equal(stepSpace(sp, 'gone', 1), 'b'); // unknown counts as the first

console.log('tree checks OK');

import { search } from '../lib/search';
import { restoreSpaces, snapshotUrlSpaces } from '../lib/tabspaces';
{
  const items = [
    { kind: 'link' as const, title: 'GitHub pull requests', url: 'https://github.com/pulls' },
    { kind: 'tab' as const, title: 'Pull requests - rent', url: 'https://github.com/rent/pulls', tabId: 1 },
    { kind: 'pin' as const, title: 'Gmail', url: 'https://mail.google.com/' },
    { kind: 'tab' as const, title: 'Gmail', url: 'https://mail.google.com/#inbox', tabId: 2 },
  ];
  assert.equal(search(items, 'pull req')[0]!.kind, 'tab'); // starts-with beats the link
  assert.equal(search(items, 'github').length, 2);
  assert.equal(search(items, 'zzz').length, 0);
  assert.equal(search(items, '').length, 3); // gmail duplicate collapsed
  assert.equal(search(items, 'gmail')[0]!.tabId, 2); // tab wins the duplicate
  assert.equal(search(items, 'mail.google')[0]!.title, 'Gmail'); // url match

  const snap = snapshotUrlSpaces([
    { url: 'https://a.com/#x', spaceId: 'home' },
    { url: 'https://a.com/', spaceId: 'work' },
    { url: 'chrome-extension://abc/page.html', spaceId: 'home' },
    { url: 'https://b.com/', spaceId: 'work' },
  ]);
  assert.deepEqual(snap, { 'https://a.com/': ['home', 'work'], 'https://b.com/': ['work'] });

  // Same page open twice: each tab gets back its own space, in order; unknown spaces are ignored.
  const restored = restoreSpaces(
    [
      { id: 10, url: 'https://a.com/' },
      { id: 11, url: 'https://a.com/#z' },
      { id: 12, url: 'https://b.com/' },
      { id: 13, url: 'https://new.com/' },
    ],
    { ...snap, 'https://b.com/': ['gone'] },
    new Set(['home', 'work']),
  );
  assert.deepEqual(restored, { '10': 'home', '11': 'work' });
}

{
  const n = (id: string, parentId: string | null, type: 'folder' | 'link', extra = {}): TreeNode => ({ id, parentId, type, title: id, ...extra });
  const tree = [n('a', null, 'folder', { icon: '\u{1F4C1}' }), n('b', 'a', 'link', { url: 'https://x.com' }), n('c', 'a', 'folder'), n('d', 'c', 'link', { url: 'https://y.com' }), n('z', null, 'link', { url: 'https://z.com' })];
  let k = 0;
  const dup = duplicateNode(tree, 'a', () => `new${++k}`);
  assert.equal(dup.length, 9);
  assert.deepEqual(dup.slice(0, 1).map((x) => x.id), ['a']);
  assert.equal(dup[1]!.id, 'new1');
  assert.equal(dup[1]!.title, 'a copy');
  assert.equal(dup[1]!.parentId, null);
  assert.equal(dup.find((x) => x.id === 'new2')!.parentId, 'new1'); // b copy under the new folder
  assert.equal(dup.find((x) => x.id === 'new4')!.parentId, 'new3'); // nested copy keeps its own parent
  assert.equal(dup.find((x) => x.id === 'new2')!.title, 'b'); // only the root copy is renamed
  assert.equal(dup[dup.length - 1]!.id, 'z');
  assert.equal(duplicateNode(tree, 'nope').length, tree.length);

  const lifted = liftChildren(tree, 'a', 's2');
  assert.ok(!lifted.some((x) => x.id === 'a'));
  assert.deepEqual(lifted.find((x) => x.id === 'b'), { ...tree[1], parentId: null, spaceId: 's2' });
  assert.equal(lifted.find((x) => x.id === 'd')!.parentId, 'c'); // grandchildren stay nested

  assert.equal(cleanIcon('\u{1F680}'), '\u{1F680}');
  assert.equal(cleanIcon(' '), undefined);
  assert.equal(cleanIcon('<b>'), undefined);
  assert.equal(cleanIcon('x'.repeat(40)), undefined);
  assert.equal(parseImport([{ id: '1', parentId: null, type: 'folder', title: 't', icon: '\u{1F4C1}' }])[0]!.icon, '\u{1F4C1}');
  assert.equal(parseImport([{ id: '1', parentId: null, type: 'folder', title: 't', icon: '<img>' }])[0]!.icon, undefined);

  // security & validation: prototype keys, oversized ids, pins, spaces
  assert.throws(() => parseImport([{ id: '__proto__', parentId: null, type: 'live', title: 't', query: 'is:pr' }]));
  assert.throws(() => parseImport([{ id: 'x'.repeat(65), parentId: null, type: 'folder', title: 't' }]));
  assert.throws(() => parsePins({ pins: [{ id: 'constructor', url: 'https://a.com', title: 'A' }] }));
  assert.equal(parsePins({ pins: [{ id: 'p1', url: 'https://a.com', title: 'A', spaceId: 'home' }] })?.length, 1);
  assert.throws(() => parseSpaces({ spaces: [] }));
  assert.throws(() => parseSpaces({ spaces: [{ id: '__proto__', name: 'Bad', color: '#000' }] }));
  const validSpaces = parseSpaces({ spaces: [{ id: 'home', name: 'Home', color: '#6c9bff' }] })!;
  assert.equal(dropUnknownSpaces([{ spaceId: 'ghost' }, { spaceId: 'home' }], validSpaces)[0]!.spaceId, undefined);
}
