// node functions/test/privateUnreadCap.test.js — unread cap for DM pushes (2026-12-11).
const assert = require('assert');
const { _internals: { overUnreadCap, UNREAD_CAP } } = require('../notifyPrivateMessage');
assert.strictEqual(UNREAD_CAP, 3);
for (const n of [undefined, null, 0, 1, 2, 3, '3']) assert.strictEqual(overUnreadCap(n), false, `push at ${n}`);
for (const n of [4, 5, 40, '4']) assert.strictEqual(overUnreadCap(n), true, `skip at ${n}`);
console.log('privateUnreadCap: all checks passed');
