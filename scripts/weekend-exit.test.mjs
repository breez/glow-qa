#!/usr/bin/env node
import assert from 'node:assert/strict';
import { decide, fridayOf, outcome } from './weekend-exit.mjs';

const at = (iso) => Date.parse(iso);
const watch = (kind, message, nextCheck = 0) => ({ nextCheck, outcome: { kind, message, at: '2027-01-02T23:40:00.000Z' } });
const weekend = { friday: '2027-01-01', tries: 1 };

for (const day of ['2027-01-01T10:17Z', '2027-01-03T22:17Z', '2027-01-04T05:00Z']) assert.equal(fridayOf(at(day)), '2027-01-01', day);
assert.equal(fridayOf(at('2027-01-08T00:01Z')), '2027-01-08');

// A look: starts on Friday, tries again, not after Saturday noon, not on last weekend's exit.
const fri = at('2027-01-01T10:17Z');
assert.equal(decide({ now: fri }), 'start');
assert.equal(decide({ weekend: { friday: '2026-12-25', tries: 1 }, watch: watch('progress', '3/9 processed'), now: fri }), 'start');
assert.equal(decide({ weekend, now: at('2027-01-01T13:17Z') }), 'start');
assert.equal(decide({ weekend: { ...weekend, tries: 3 }, now: at('2027-01-01T19:17Z') }), 'nothing');
assert.equal(decide({ now: at('2027-01-02T13:17Z') }), 'nothing');
const later = at('2027-01-02T13:17Z');
assert.equal(decide({ weekend, watch: watch('progress', '3/9 processed', later + 20 * 60_000), now: later }), 'visit');
assert.equal(decide({ weekend, watch: watch('progress', '3/9 processed', later + 3 * 3600_000), now: later }), 'nothing');
assert.equal(decide({ weekend, watch: watch('problem', 'stuck', later - 1), now: later }), 'visit');
assert.equal(decide({ weekend, watch: watch('finished', 'x', later - 1), now: later }), 'nothing');

// Monday's words.
const mon = at('2027-01-04T06:20Z');
const landed = watch('finished', 'Exit finished: ₿41842 delivered');
assert.deepEqual(outcome({ weekend, watch: landed, now: mon }), {
  ok: true,
  text: 'The weekend exit landed on Saturday 23:40 UTC: ₿41842 back in the wallet',
});
assert.equal(outcome({ weekend: { ...weekend, problems: ['a step was late'] }, watch: landed, now: mon }).ok, false);
assert.match(outcome({ weekend, watch: watch('progress', '7/9 processed'), now: mon }).text, /has not landed yet\. Last look, Saturday 23:40 UTC: 7\/9 processed$/);
assert.match(outcome({ weekend, watch: watch('problem', 'the exit is paused'), now: mon }).text, /has not landed\. .*the exit is paused$/);
assert.match(outcome({ weekend: { ...weekend, tries: 3 }, now: mon }).text, /did not start, after 3 tries$/);
assert.match(outcome({ now: mon }).text, /did not run$/);
assert.match(outcome({ weekend: { friday: '2026-12-25', tries: 1 }, watch: landed, now: mon }).text, /did not run$/);
console.log('weekend exit ok');
