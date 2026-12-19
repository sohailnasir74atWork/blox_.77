/**
 * fetch for the server-side Supabase clients, with a time limit.
 *
 * Why (bugs LOG 2026-12-17): since chat moved to our own Supabase server
 * behind Cloudflare, about 1 in 120 calls from Cloud Functions never gets an
 * answer. With plain fetch the push function then waits its full 30 s and the
 * notification is lost. Here a call that has no response headers after
 * TIMEOUT_MS is aborted; a read (GET/HEAD) is tried once more, a write is not
 * (it may already have been applied).
 *
 * Keep this file identical in adoptme-jan7/functions and Blox_Fruit/functions.
 */

const TIMEOUT_MS = 5000;

async function supabaseFetch(input, init = {}) {
  const method = String(init.method || 'GET').toUpperCase();
  const attempts = method === 'GET' || method === 'HEAD' ? 2 : 1;
  const outer = init.signal;

  for (let attempt = 1; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error('supabase fetch timeout')), TIMEOUT_MS);
    const onOuterAbort = () => ctrl.abort(outer.reason);
    if (outer) {
      if (outer.aborted) ctrl.abort(outer.reason);
      else outer.addEventListener('abort', onOuterAbort, { once: true });
    }
    try {
      return await fetch(input, { ...init, signal: ctrl.signal });
    } catch (err) {
      if (attempt >= attempts || (outer && outer.aborted)) throw err;
      console.warn(`[supabaseFetch] ${method} retry after ${err && (err.message || err.name)}`);
    } finally {
      clearTimeout(timer);
      if (outer) outer.removeEventListener('abort', onOuterAbort);
    }
  }
}

module.exports = { supabaseFetch, TIMEOUT_MS };
