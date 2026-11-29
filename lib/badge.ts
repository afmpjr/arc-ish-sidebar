/** Unread counter that web apps put in the tab title, or 0. Examples: "(3) Inbox", "Inbox (12) - x", "eDesk (29) - DAS-1", "4 novos itens - Slack". */
export function titleCount(title: string): number {
  const m =
    /^\((\d{1,4})\+?\)/.exec(title) ??
    /^[^()]{1,40} \((\d{1,4})\)(?: [-|]|$)/.exec(title) ??
    /\b(\d{1,4})\+? (?:novos? itens|new items?|unread|n[aã]o lidas?)\b/i.exec(title);
  return m ? Number(m[1]) : 0;
}

export function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}
