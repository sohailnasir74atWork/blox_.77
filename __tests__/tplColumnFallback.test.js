// A build that reaches users before supabase/062_safe_chat_under_9.sql is
// applied must keep DMs working. Fake PostgREST below answers like a database
// with or without the private_messages.tpl column.

const mockDb = { has062: false, calls: [] };

function mockAnswer(call) {
  const { op, cols, payload } = call;
  if (op === 'insert' && !mockDb.has062 && 'tpl' in payload) {
    return { data: null, error: { code: 'PGRST204', message: "Could not find the 'tpl' column of 'private_messages' in the schema cache" } };
  }
  if (!mockDb.has062 && cols && cols.split(', ').includes('tpl')) {
    return { data: null, error: { code: '42703', message: 'column private_messages.tpl does not exist' } };
  }
  const row = { id: 'r1', chat_id: 'A_B', sender_id: 'A', recipient_id: 'B', text: payload?.text ?? 'Hi!', created_at: '2026-11-27T00:00:00Z' };
  if (cols && cols.split(', ').includes('tpl')) row.tpl = payload?.tpl ?? 'hi';
  return { data: op === 'insert' ? row : [row], error: null };
}

jest.mock('../Code/Supabase/client', () => {
  const builder = () => {
    const call = { op: 'select', cols: null, payload: null };
    const b = {
      select(cols) { call.cols = cols; return b; },
      insert(p) { call.op = 'insert'; call.payload = p; return b; },
      eq() { return b; }, order() { return b; }, limit() { return b; },
      or() { return b; }, single() { return b; }, maybeSingle() { return b; },
      then(resolve, reject) {
        mockDb.calls.push(call);
        return Promise.resolve(mockAnswer(call)).then(resolve, reject);
      },
    };
    return b;
  };
  return { supabase: { from: () => builder(), rpc: () => Promise.resolve({ data: null, error: null }) } };
});

let pm;
beforeEach(() => {
  jest.resetModules();
  mockDb.calls = [];
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  pm = require('../Code/Supabase/privateMessagesBackend');
});
afterEach(() => console.warn.mockRestore());

const base = { chatId: 'A_B', senderId: 'A', recipientId: 'B' };

describe('before 062', () => {
  beforeEach(() => { mockDb.has062 = false; });

  test('history loads, then reads skip tpl', async () => {
    const rows = await pm.loadPrivateMessages('A_B');
    expect(rows).toHaveLength(1);
    expect(rows[0].tpl).toBeNull();
    await pm.loadPrivateMessages('A_B');
    expect(mockDb.calls.pop().cols.split(', ')).not.toContain('tpl');
  });

  test('a template send still goes out, as plain text', async () => {
    const msg = await pm.sendPrivateMessage({ ...base, text: 'Hi!', tpl: 'hi' });
    expect(msg.text).toBe('Hi!');
    const last = mockDb.calls.pop();
    expect('tpl' in last.payload).toBe(false);
  });
});

describe('after 062', () => {
  beforeEach(() => { mockDb.has062 = true; });

  test('tpl is read and mapped', async () => {
    const rows = await pm.loadPrivateMessages('A_B');
    expect(rows[0].tpl).toBe('hi');
  });

  test('tpl is sent only when set', async () => {
    await pm.sendPrivateMessage({ ...base, text: 'free text' });
    expect('tpl' in mockDb.calls.pop().payload).toBe(false);
    const msg = await pm.sendPrivateMessage({ ...base, text: 'Hi!', tpl: 'hi' });
    expect(mockDb.calls.pop().payload.tpl).toBe('hi');
    expect(msg.tpl).toBe('hi');
  });
});
