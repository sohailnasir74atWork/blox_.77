// First Trades-feed page per status filter, reused for 2 min across tab
// re-mounts and filter toggles (2026-12-03, Firebase cost cut: each reload
// read 30 Firestore docs). Cleared whenever the player posts, deletes or
// boosts a trade, so their own change always shows on the next load.
export const FIRST_PAGE_TTL_MS = 2 * 60 * 1000;
export const firstPageCache = new Map();
export const invalidateTradesFeed = () => firstPageCache.clear();
