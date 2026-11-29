// Parser checks for lib/github.ts against the response shape observed on github.com/search.
// Run: pnpm check:github
import assert from 'node:assert/strict';
import { searchPulls } from '../lib/github';

const respond = (body: unknown, init: ResponseInit = {}) => {
  globalThis.fetch = (async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), init)) as typeof fetch;
};
const page = (extra: Record<string, unknown>, results: unknown[]) => ({
  meta: { title: 'x' },
  payload: { search_results: { result_count: results.length, page_count: 1, logged_in: true, results, ...extra } },
});
const hit = (over: Record<string, unknown> = {}) => ({
  number: 380,
  hl_title: 'Fix <em>thing</em>',
  repo: { repository: { owner_login: 'xsellco', name: 'dashboard' } },
  ...over,
});

// happy path: URL built from owner/name/number, highlight tags stripped
respond(page({}, [hit()]));
let r = await searchPulls('is:pr');
assert.equal(r.count, 1);
assert.deepEqual(r.items[0], { title: 'Fix thing', url: 'https://github.com/xsellco/dashboard/pull/380', repo: 'xsellco/dashboard', number: 380 });

// malicious or malformed owner/name is dropped, count is still reported
respond(page({}, [hit({ repo: { repository: { owner_login: '../evil', name: 'x' } } }), hit({ number: 'nope' }), hit({ number: 1e21 }), hit({ number: 1.5 }), hit({ number: 0 }), hit()]));
r = await searchPulls('is:pr');
assert.equal(r.count, 6);
assert.equal(r.items.length, 1);

// signed out / wrong shapes surface clear errors
respond(page({ logged_in: false }, []));
await assert.rejects(searchPulls('q'), /Not signed in/);
respond('<html>login</html>', { status: 200 });
await assert.rejects(searchPulls('q'), /Not signed in/);
respond({ meta: {}, payload: {} });
await assert.rejects(searchPulls('q'), /format changed/);
respond('', { status: 429 });
await assert.rejects(searchPulls('q'), /429/);
globalThis.fetch = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
await assert.rejects(searchPulls('q'), /Could not reach github\.com/);

console.log('github checks OK');
