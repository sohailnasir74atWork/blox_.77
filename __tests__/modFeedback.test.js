jest.mock('../Code/Supabase/client', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('../Code/Helper/deviceFingerprint', () => ({ getDeviceFingerprint: jest.fn(async () => 'dev-test-123') }));
jest.mock('react-native-mmkv', () => {
  const stores = new Map();
  return {
    createMMKV: ({ id } = {}) => {
      if (!stores.has(id)) stores.set(id, new Map());
      const m = stores.get(id);
      return {
        getString: (k) => m.get(k),
        set: (k, v) => m.set(k, v),
        remove: (k) => m.delete(k),
      };
    },
  };
});

const fs = require('fs');
const path = require('path');
const { supabase } = require('../Code/Supabase/client');
const { getDeviceFingerprint } = require('../Code/Helper/deviceFingerprint');
const mf = require('../Code/Helper/modFeedback');

const ROOT = path.join(__dirname, '..');
const SQL = fs.readFileSync(path.join(ROOT, 'supabase', '064_mod_feedback.sql'), 'utf8');
const RULES = JSON.parse(SQL.match(/_mfb_rules\(\)[\s\S]*?select '(\{[\s\S]*?\})'::jsonb/)[1]);
const EN = require('../Code/Translation/en.json');
// A t() that shows which key and values were asked for.
const t = (key, opts) => `${key}${opts ? JSON.stringify(opts) : ''}`;

beforeEach(() => {
  supabase.rpc.mockReset();
});

describe('kept in step with 064_mod_feedback.sql', () => {
  test('tags', () => {
    expect(mf.PUBLIC_TAGS.map((x) => x.key)).toEqual(RULES.publicTags);
    expect(mf.PRIVATE_TAGS.map((x) => x.key)).toEqual(RULES.privateTags);
  });

  test('the public side has no criticism tags', () => {
    expect(RULES.publicTags).not.toEqual(expect.arrayContaining(['too_strict']));
    expect(RULES.publicTags.some((k) => ['too_strict', 'too_lenient', 'rude', 'abuse', 'unfair'].includes(k))).toBe(false);
  });

  test('flag reasons', () => {
    const inSql = SQL.match(/reason in \('untrue'[^)]*\)/)[0].match(/'(\w+)'/g).map((s) => s.slice(1, -1));
    expect(mf.FLAG_REASONS).toEqual(inSql);
  });

  test('limits', () => {
    for (const k of ['publicMin', 'publicMax', 'privateMax', 'maxTags', 'windowDays']) {
      expect(mf.LIMITS[k]).toBe(RULES[k]);
    }
    expect(SQL).toContain(`length(v_reason) not between ${mf.LIMITS.disputeMin} and ${mf.LIMITS.disputeMax}`);
  });

  test('every reason the server can return has its own message', () => {
    const reasons = new Set([...SQL.matchAll(/'reason', '(\w+)'/g)].map((m) => m[1]));
    // _mfb_restricted returns these through a variable.
    reasons.add('banned');
    reasons.add('muted');
    reasons.delete('bad_kind'); // the app never sends a bad kind
    reasons.delete('bad_action'); // admin-only, shown raw
    const generic = mf.reasonText(t, { reason: 'nope' });
    for (const r of reasons) {
      expect([r, mf.reasonText(t, { reason: r, min: 10, max: 200, days: 7 })]).not.toEqual([r, generic]);
    }
  });
});

describe('translations', () => {
  const files = ['Code/Helper/modFeedback.js', 'Code/Engagement/ModsScreen.js',
    'Code/Engagement/ModFeedbackScreen.js', 'Code/Engagement/ModFeedbackComposer.js'];
  const src = files.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const used = new Set([...src.matchAll(/mod_feedback\.([a-z_]+)(?=['`])/g)].map((m) => m[1]));
  // Built from tag / flag keys: mod_feedback.tag_${key} etc.
  for (const x of mf.PUBLIC_TAGS) used.add(`tag_${x.key}`);
  for (const x of mf.PRIVATE_TAGS) used.add(`ptag_${x.key}`);
  for (const k of mf.FLAG_REASONS) used.add(`flag_${k}`);
  for (const p of ['tag_', 'ptag_', 'flag_']) used.delete(p);

  const locales = fs.readdirSync(path.join(ROOT, 'Code', 'Translation')).filter((f) => f.endsWith('.json'));

  test('all 11 locales, and the key scan found the screens\' keys', () => {
    expect(locales).toHaveLength(11);
    expect(used.size).toBeGreaterThan(90);
    expect(used.has('thanks_count') && used.has('appeal_title') && used.has('month_summary')).toBe(true);
  });

  test.each(locales)('%s has every key the screens use', (file) => {
    const block = require(path.join(ROOT, 'Code', 'Translation', file)).mod_feedback || {};
    const missing = [...used].filter((k) => !(k in block) && !(`${k}_other` in block));
    expect(missing).toEqual([]);
    for (const [k, v] of Object.entries(block)) {
      expect([k, typeof v === 'string' && v.length > 0]).toEqual([k, true]);
    }
  });

  test('spec wording in English', () => {
    expect(EN.mod_feedback.sent_held).toBe('Sent — it appears after a quick check.');
    expect(EN.mod_feedback.private_privacy).toBe('Only admins see this. The mod never sees your name or your words.');
    expect(EN.mod_feedback.appeal_title).toBe('This mod acted on your account recently');
    expect(EN.mod_feedback.month_not_enough).toBe('Not enough feedback yet this month');
  });
});

describe('small helpers', () => {
  test('topCompliments: most picked first', () => {
    const top = mf.topCompliments({ fair: 2, kind: 5, fast: 0, too_strict: 9 }, 2);
    expect(top.map((x) => [x.key, x.count])).toEqual([['kind', 5], ['fair', 2]]);
    expect(mf.topCompliments(undefined)).toEqual([]);
  });

  test('monthText', () => {
    expect(mf.monthText(t, { enough: false })).toBe('mod_feedback.month_not_enough');
    expect(mf.monthText(t, null)).toBe('mod_feedback.month_not_enough');
    const s = mf.monthText(t, { enough: true, avg: 4.6, count: 7, top: ['kind', 'fair'] });
    expect(s).toContain('mod_feedback.month_summary{"avg":"4.6","count":7}');
    expect(s).toContain('mod_feedback.ptag_kind, mod_feedback.ptag_fair');
  });
});

describe('summary cache', () => {
  test('cached per account, forced, and an old copy when the call fails', async () => {
    const data = { mods: { M1: { notes: 2, thanks: 3, tags: { kind: 2 } } }, thanked: [], self: null };
    supabase.rpc.mockResolvedValueOnce({ data, error: null });
    expect(await mf.getSummary({ uid: 'U1', force: true })).toEqual(data);
    expect(await mf.getSummary({ uid: 'U1' })).toEqual(data);
    expect(supabase.rpc).toHaveBeenCalledTimes(1);

    supabase.rpc.mockResolvedValueOnce({ data: { mods: {}, thanked: ['M9'], self: null }, error: null });
    expect((await mf.getSummary({ uid: 'U2' })).thanked).toEqual(['M9']); // another account: its own copy
    expect(supabase.rpc).toHaveBeenCalledTimes(2);

    supabase.rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    expect(await mf.getSummary({ uid: 'U1', force: true })).toEqual(data);
  });

  test('never throws, even with nothing cached', async () => {
    supabase.rpc.mockRejectedValueOnce(new Error('offline'));
    expect(await mf.getSummary({ uid: 'NEW', force: true })).toEqual({ mods: {}, thanked: [], self: null });
  });

  test('a thank updates the cached copy without another call', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: { mods: { M1: { notes: 1, thanks: 3, tags: {} } }, thanked: [], self: null }, error: null });
    await mf.getSummary({ uid: 'U3', force: true });

    supabase.rpc.mockResolvedValueOnce({ data: { ok: true, thanks: 4 }, error: null });
    expect(await mf.thankMod('M1', 'U3')).toEqual({ ok: true, thanks: 4 });
    expect(supabase.rpc).toHaveBeenLastCalledWith('mod_feedback_thank', { p_mod: 'M1', p_device: 'dev-test-123' });

    supabase.rpc.mockResolvedValueOnce({ data: { ok: true, thanks: 1 }, error: null });
    await mf.thankMod('M2', 'U3');

    const s = await mf.getSummary({ uid: 'U3' });
    expect(supabase.rpc).toHaveBeenCalledTimes(3);
    expect(s.thanked).toEqual(['M1', 'M2']);
    expect(s.mods.M1).toEqual({ notes: 1, thanks: 4, tags: {} });
    expect(s.mods.M2).toEqual({ notes: 0, tags: {}, thanks: 1 });
  });
});

describe('writes', () => {
  test('public note: device id, positive tags, trimmed to 200', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: { ok: true, status: 'held' }, error: null });
    expect(await mf.submitNote('M1', ['kind'], 'x'.repeat(400))).toEqual({ ok: true, status: 'held' });
    const [fn, args] = supabase.rpc.mock.calls[0];
    expect(fn).toBe('mod_feedback_submit');
    expect(args).toMatchObject({ p_mod: 'M1', p_kind: 'public', p_tags: ['kind'], p_device: 'dev-test-123', p_stars: null });
    expect(args.p_body).toHaveLength(mf.LIMITS.publicMax);
  });

  test('private feedback: stars, tags, comment trimmed to 500', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: { ok: true, status: 'open', appeal: true }, error: null });
    await mf.submitPrivate('M1', 2, ['too_strict'], 'y'.repeat(600));
    const [fn, args] = supabase.rpc.mock.calls[0];
    expect(fn).toBe('mod_feedback_submit');
    expect(args).toMatchObject({ p_mod: 'M1', p_kind: 'private', p_tags: ['too_strict'], p_stars: 2 });
    expect(args.p_body).toHaveLength(mf.LIMITS.privateMax);
  });

  test('no device id: nothing sent', async () => {
    getDeviceFingerprint.mockResolvedValueOnce(null);
    expect(await mf.thankMod('M1', 'U1')).toEqual({ ok: false, reason: 'device' });
    getDeviceFingerprint.mockResolvedValueOnce(null);
    expect(await mf.submitPrivate('M1', 5, [], '')).toEqual({ ok: false, reason: 'device' });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  test('network errors throw', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await expect(mf.submitNote('M1', ['kind'], '')).rejects.toThrow('offline');
  });

  test('admin calls pass their arguments', async () => {
    supabase.rpc.mockResolvedValueOnce({ data: { items: [], next: null }, error: null });
    await mf.adminQueue('reports', { mod: 'M1', before: 40 });
    expect(supabase.rpc).toHaveBeenLastCalledWith('mod_feedback_admin_queue', { p_view: 'reports', p_mod: 'M1', p_before: 40, p_limit: 20 });
    supabase.rpc.mockResolvedValueOnce({ data: { ok: true }, error: null });
    expect(await mf.adminAct(7, 'close')).toEqual({ ok: true });
    expect(supabase.rpc).toHaveBeenLastCalledWith('mod_feedback_admin_act', { p_id: 7, p_action: 'close', p_note: null });
  });
});
