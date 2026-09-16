import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  seedFrom, rng, synthName, synthRecord, generateChaff,
  piiScan, generateSafeChaff, synthTag, isOurs,
  canaryToken, isCanary, credibility, collectorBurden,
} from '../kernel/chaff.mjs';

// a tiny deterministic injected hash whose first chars VARY with content — the kernel treats it as
// opaque hex; only its determinism + content-sensitivity matter here (real deploys inject sha256).
const H = (s) => {
  const str = String(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0').repeat(3).slice(0, 24);
};

// --- seedFrom (FNV-1a) — pin exact values so hash mutations die -------------
test('seedFrom pins exact FNV-1a seeds and coerces non-strings', () => {
  assert.equal(seedFrom(''), 2166136261);       // the FNV offset basis, untouched
  assert.equal(seedFrom('abc'), 440920331);
  assert.notEqual(seedFrom('abc'), seedFrom('acb'));   // order matters
  assert.equal(typeof seedFrom(12345), 'number');      // coerces, no throw
  assert.equal(Number.isFinite(seedFrom(null)), true);
});

// --- rng (mulberry32) — pin the exact stream so operator mutations die ------
test('rng is deterministic and pins its exact first draws', () => {
  const r = rng(42);
  assert.ok(Math.abs(r() - 0.6011037519) < 1e-9);
  assert.ok(Math.abs(r() - 0.4482905590) < 1e-9);
  assert.ok(Math.abs(r() - 0.8524657935) < 1e-9);
  // every draw is in [0,1)
  const r2 = rng(7);
  for (let i = 0; i < 50; i++) { const v = r2(); assert.ok(v >= 0 && v < 1, `draw ${v} out of range`); }
  // same seed -> same stream (the owner can regenerate their own chaff)
  const a = rng(99), b = rng(99);
  assert.equal(a(), b());
  // garbage seed -> 0-seeded, still finite, no throw
  assert.ok(Number.isFinite(rng('nope')()));
});

// --- generation is deterministic + plausible --------------------------------
test('generateChaff is deterministic for a seed and honours count', () => {
  const out = generateChaff('alice', { count: 3 });
  assert.equal(out.length, 3);
  // exact pinned structure — kills pick()/synthRecord() logic mutations
  assert.deepEqual(out[0], { kind: 'location', place: 'a cafe', lat: 83.42, lon: -96.16 });
  assert.equal(out[1].kind, 'contact');
  assert.equal(out[1].name, 'Solash');
  assert.equal(out[1].handle, 'solash@notes.example');
  // same seed -> identical output; different seed -> different
  assert.deepEqual(generateChaff('alice', { count: 3 }), out);
  assert.notDeepEqual(generateChaff('bob', { count: 3 }), out);
  // count 0 -> empty; negative -> 0 (clampCount floor); default is 10
  assert.equal(generateChaff('x', { count: 0 }).length, 0);
  assert.equal(generateChaff('x', { count: -5 }).length, 0);
  assert.equal(generateChaff('x').length, 10);
  // hostile opts never throw
  assert.ok(Array.isArray(generateChaff(null, 'nope')));
});

test('synthRecord kinds and synthName are total on bad input', () => {
  const next = rng(1);
  assert.equal(synthRecord(next, 'contact').kind, 'contact');
  assert.equal(synthRecord(next, 'location').kind, 'location');
  assert.equal(synthRecord(next, 'garbage').kind, 'message');   // unknown -> message
  assert.equal(synthRecord(next).kind, 'message');
  // no generator -> still returns a record, never throws
  assert.equal(typeof synthRecord().kind, 'string');
  assert.equal(typeof synthName(), 'string');
});

test('synthName index boundary: a draw of 1 maps to the LAST syllable, not past it', () => {
  // a generator that returns 1 pushes the index to list.length; the guard must clamp to length-1,
  // not read list[length] (undefined -> "Anon"). Kills the `< / <=` and `-1 / +1` mutants in pick().
  assert.equal(synthName(() => 1), 'Corcor');   // SYL[15] twice, capitalised
});

// --- THE CROWN INVARIANT: piiScan ------------------------------------------
test('piiScan catches a real forbidden token and clears clean chaff', () => {
  const leak = { kind: 'message', to: 'Bob', text: 'call Jane Doe at home' };
  const scan = piiScan(leak, ['Jane Doe', '555-1234']);
  assert.equal(scan.safe, false);
  assert.deepEqual(scan.hits, ['Jane Doe']);        // case-insensitive substring hit
  // a purely synthetic record with none of the forbidden tokens is safe
  assert.equal(piiScan({ kind: 'contact', name: 'Solash' }, ['Jane Doe']).safe, true);
});

test('piiScan boundary: a BLANK forbidden token must NOT match everything', () => {
  // this is the load-bearing guard — an empty needle in String.includes matches ALL,
  // which would flag every record unsafe. The needle.length===0 skip must hold.
  const rec = { kind: 'message', to: 'Kalo', text: 'x' };
  assert.equal(piiScan(rec, ['   ', '']).safe, true);   // blanks ignored -> safe
  assert.deepEqual(piiScan(rec, ['', '  ']).hits, []);
  // a non-string forbidden entry is skipped, not coerced into a match
  assert.equal(piiScan(rec, [null, 123, {}]).safe, true);
  // no forbidden list at all -> safe, no throw
  assert.equal(piiScan(rec).safe, true);
  assert.equal(piiScan(rec, 'not-an-array').safe, true);
  // an undefined VALUE contributes nothing to the scan text — it must NOT surface the literal word
  // "undefined". Kills the flattenToString null/undefined-guard mutant that would stringify it.
  assert.equal(piiScan({ k: undefined }, ['undefined']).safe, true);
});

test('generateSafeChaff proves the batch PII-free and reports rejects', () => {
  // synthetic vocabulary shares nothing with these real tokens -> nothing rejected
  const r = generateSafeChaff('alice', ['Jane Doe', '4111111111111111'], { count: 20 });
  assert.equal(r.generated, 20);
  assert.equal(r.rejected, 0);
  assert.equal(r.safe, true);
  assert.equal(r.records.length, 20);
  // and every kept record independently passes the scan (the guarantee, re-checked)
  for (const rec of r.records) assert.equal(piiScan(rec, ['Jane Doe', '4111111111111111']).safe, true);
});

// --- provable-synthetic marker ---------------------------------------------
test('synthTag/isOurs: the owner recognises their own chaff, others cannot', () => {
  const rec = { kind: 'message', to: 'Kalo', text: 'x' };
  const tag = synthTag(rec, 'OWNER-KEY', H);
  assert.equal(typeof tag, 'string');
  assert.ok(tag.length > 0);
  assert.equal(isOurs(rec, tag, 'OWNER-KEY', H), true);
  // wrong key -> not recognised
  assert.equal(isOurs(rec, tag, 'ATTACKER-KEY', H), false);
  // empty/garbage tag -> false (guards the length check, not just equality)
  assert.equal(isOurs(rec, '', 'OWNER-KEY', H), false);
  assert.equal(isOurs(rec, 42, 'OWNER-KEY', H), false);
  // no hashFn -> empty tag, and isOurs stays false
  assert.equal(synthTag(rec, 'k', null), '');
  assert.equal(isOurs(rec, '', 'k', null), false);
  // canon sorts keys: a record and its key-reorder produce the SAME tag (content-addressed, not
  // insertion-ordered). Kills the canon base-case mutants that would fall back to unsorted JSON.
  assert.equal(synthTag({ a: 1, b: 2 }, 'K', H), synthTag({ b: 2, a: 1 }, 'K', H));
  assert.equal(synthTag({ a: 1, b: 2 }, 'K', H), '60006d8c60006d8c');   // exact pin fixes canon structure
  // a STRING value must be JSON-quoted in the canonical form ("hi" not hi) — pins canon's scalar path,
  // killing the mutant that returns the unquoted String(x) for a string value.
  assert.equal(synthTag({ t: 'hi' }, 'K', H), 'd248ac7dd248ac7d');
});

// --- canary token -----------------------------------------------------------
test('canaryToken/isCanary: our own canary is recognised, tampering is not', () => {
  const c = canaryToken('seed-1', 'OWNER-KEY', H);
  assert.equal(c.kind, 'credential');
  assert.ok(c.user.startsWith('svc_'));
  assert.equal(isCanary(c, 'OWNER-KEY', H), true);
  // tamper the user -> token no longer matches
  assert.equal(isCanary({ ...c, user: 'svc_evil' }, 'OWNER-KEY', H), false);
  // wrong key -> not ours
  assert.equal(isCanary(c, 'OTHER-KEY', H), false);
  // non-credential / garbage -> false, no throw
  assert.equal(isCanary(null, 'k', H), false);
  assert.equal(isCanary({ kind: 'message' }, 'k', H), false);
  assert.equal(isCanary(c, 'OWNER-KEY', null), false);   // no hashFn
  // empty-hash guard: a hashFn that returns '' must NOT let an empty token match (expected.length>0).
  assert.equal(isCanary({ kind: 'credential', user: 'u', token: '' }, 'K', () => ''), false);
});

// --- the weapon, quantified -------------------------------------------------
test('credibility: real/(real+chaff), 0/0 is 0 (guarded), more chaff buries the signal', () => {
  assert.equal(credibility({ real: 10, chaff: 90 }), 0.1);
  assert.equal(credibility({ real: 1, chaff: 0 }), 1);
  assert.equal(credibility({ real: 0, chaff: 0 }), 0);        // no divide-by-zero (total>0 guard)
  // monotonic: adding chaff lowers credibility (better hidden)
  assert.ok(credibility({ real: 10, chaff: 990 }) < credibility({ real: 10, chaff: 90 }));
  assert.ok(Number.isFinite(credibility(null)));
  // numeric strings coerce (the === 'number' ? x : Number(x) path must convert, not passthrough)
  assert.equal(credibility({ real: '10', chaff: '90' }), 0.1);
});

test('collectorBurden: every record costs; the chaff share is pure waste', () => {
  const b = collectorBurden({ real: 100, chaff: 900, parseCostEach: 0.001, storeCostEach: 0 });
  assert.equal(b.records, 1000);
  assert.ok(Math.abs(b.cost - 1) < 1e-9);              // 1000 * 0.001
  assert.ok(Math.abs(b.wastedCost - 0.9) < 1e-9);      // 900 * 0.001
  assert.ok(Math.abs(b.wastedFraction - 0.9) < 1e-9);
  // 0 records -> 0 fraction, no NaN
  assert.equal(collectorBurden({ real: 0, chaff: 0 }).wastedFraction, 0);
  assert.ok(Number.isFinite(collectorBurden(null).cost));
});
