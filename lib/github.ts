import type { LiveItem } from './types';

// Uses the browser's github.com session (cookies), not the REST API: api.github.com
// does not accept cookie auth. This is the JSON the github.com search page itself uses.
// Undocumented, so every field is validated and shape changes surface as an error.
const SEARCH_URL = 'https://github.com/search';

export interface SearchResult {
  count: number;
  items: LiveItem[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const SEGMENT = /^[A-Za-z0-9._-]+$/;

function toItem(v: unknown): LiveItem | null {
  if (!isRecord(v) || !isRecord(v.repo)) return null;
  const num = v.number;
  if (typeof num !== 'number' || !Number.isSafeInteger(num) || num < 1) return null;
  const repo = isRecord(v.repo.repository) ? v.repo.repository : null;
  const owner = repo?.owner_login;
  const name = repo?.name;
  // Only well-formed owner/name pairs: the URL is built here and opened as a tab.
  if (typeof owner !== 'string' || typeof name !== 'string' || !SEGMENT.test(owner) || !SEGMENT.test(name)) {
    return null;
  }
  const rawTitle = typeof v.hl_title === 'string' ? v.hl_title : '';
  const title = rawTitle.replace(/<[^>]*>/g, '').trim().slice(0, 200) || `#${num}`;
  return { title, url: `https://github.com/${owner}/${name}/pull/${num}`, repo: `${owner}/${name}`, number: num };
}

export async function searchPulls(query: string): Promise<SearchResult> {
  let res: Response;
  try {
    res = await fetch(`${SEARCH_URL}?q=${encodeURIComponent(query)}&type=pullrequests`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
  } catch {
    // A redirect to the login page lands here (that URL is outside our host permission).
    throw new Error('Could not reach github.com (are you signed in?)');
  }

  if (res.status === 429) throw new Error('GitHub rate limit (429), will retry');
  if (!res.ok) throw new Error(`GitHub ${res.status}`);

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error('Not signed in to github.com');
  }

  const payload = isRecord(body) && isRecord(body.payload) ? Object.values(body.payload)[0] : undefined;
  if (!isRecord(payload) || !Array.isArray(payload.results) || typeof payload.result_count !== 'number') {
    throw new Error('Unexpected github.com response (format changed?)');
  }
  if (payload.logged_in === false) throw new Error('Not signed in to github.com');

  const items = payload.results.map(toItem).filter((i): i is LiveItem => i !== null);
  return { count: payload.result_count, items };
}
