// chaff.mjs — CHAFF: opt-in, provable counter-surveillance decoy generation. Pure, total, gated.
//
// The idea (Simon, 2026-09-16): on-device spyware exfiltrates your phone's data to a collector whose
// back-end MUST ingest and parse it, unattended, at scale. That parsing is their soft belly — the same
// volume-economics the-toll taxes in scrapers. You cannot un-send what the spyware already read, and you
// cannot reach into its pipe. But you CAN control what is lying around on your own device for it to steal.
// So: continuously seed the device with plausible SYNTHETIC decoys ("chaff") and booby-trapped canary
// tokens. The resident spyware harvests them and forwards them, and now the collector drowns — their
// storage/triage cost explodes and their signal-to-noise collapses. Real activity is buried statistically.
//
// This is the-toll INVERTED: instead of taxing people scraping YOUR server, it taxes people surveilling
// EVERYONE's phones — opt-in, owner-installed, stronger the more people run it. It is NOT a worm: nothing
// here sends, installs, or targets another device. It is a LOCAL generator — the owner seeds their OWN
// device; a resident spyware (if any) picks the decoys up on its own. Companion to plainsight (the hard
// wall: no software beats an owned device — chaff degrades the collector's AGGREGATE, it does not recover
// an already-leaked secret).
//
// THE CROWN INVARIANT (piiScan / generateSafeChaff): chaff must NEVER contain the owner's real data.
// The vocabulary is wholly synthetic, and every emitted record is PROVEN PII-free against the owner's own
// forbidden set before it is kept. A generator that could leak your real name into its noise would be
// worse than none — so that guarantee is the witness-gated heart of this file.
//
// Determinism: a seeded PRNG (no Math.random), so the same seed yields the same chaff — testable, and so
// the owner can regenerate/recognise their own stream. The hash for markers/canaries is INJECTED (like
// the-toll injects sha256), keeping this file pure logic.

// --- seeded PRNG (deterministic; garbage seed -> 0, never throws) -----------

// FNV-1a over a string -> a 32-bit unsigned seed. Total: non-strings coerce.
export function seedFrom(str) {
  const s = typeof str === 'string' ? str : S(str);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// mulberry32: a deterministic generator of numbers in [0,1). Returns a function. Total.
export function rng(seed) {
  let a = (Number.isFinite(seed) ? Math.floor(seed) : 0) >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- synthetic vocabulary (wholly invented — never real PII) ----------------
const SYL = ['ka', 'lo', 'mi', 'ren', 'ta', 'sol', 'vi', 'nor', 'el', 'dar', 'ys', 'fen', 'wyn', 'ash', 'bre', 'cor'];
const HOSTS = ['mailbox.example', 'notes.example', 'cloud.example', 'chat.example', 'drive.example'];
const ACTS = ['sent a message to', 'shared a file with', 'called', 'added a note about', 'met'];
const PLACES = ['the market', 'the office', 'the station', 'a cafe', 'the gym', 'the library'];

// pick a list element deterministically from a draw in [0,1). Total: empty list -> ''.
function pick(list, draw) {
  if (!Array.isArray(list) || list.length === 0) return '';
  const i = Math.floor(clamp01(draw) * list.length);
  return list[i < list.length ? i : list.length - 1];
}

// a plausible synthetic name: 2 syllables, capitalised. Deterministic in the generator.
export function synthName(next) {
  const draw = typeof next === 'function' ? next : () => 0;
  const a = pick(SYL, draw()), b = pick(SYL, draw());
  const s = a + b;
  return s ? s[0].toUpperCase() + s.slice(1) : 'Anon';
}

// --- decoy records ----------------------------------------------------------

// one plausible synthetic record from the generator. kinds: message | contact | location.
export function synthRecord(next, kind) {
  const draw = typeof next === 'function' ? next : () => 0;
  const k = kind === 'contact' || kind === 'location' ? kind : 'message';
  if (k === 'contact') {
    const name = synthName(draw);
    return { kind: 'contact', name, handle: name.toLowerCase() + '@' + pick(HOSTS, draw()) };
  }
  if (k === 'location') {
    // coords in a deliberately vague, plausible range — never a real fix.
    const lat = Math.round((clamp01(draw()) * 180 - 90) * 100) / 100;
    const lon = Math.round((clamp01(draw()) * 360 - 180) * 100) / 100;
    return { kind: 'location', place: pick(PLACES, draw()), lat, lon };
  }
  return { kind: 'message', to: synthName(draw), text: synthName(draw) + ' ' + pick(ACTS, draw()) + ' ' + synthName(draw) };
}

// generate `count` decoy records from a seed. Deterministic + total.
export function generateChaff(seed, opts) {
  const o = obj(opts);
  const count = clampCount(o.count, 10);
  const kinds = Array.isArray(o.kinds) && o.kinds.length ? o.kinds : ['message', 'contact', 'location'];
  const next = rng(seedFrom(S(seed)));
  const out = [];
  for (let i = 0; i < count; i++) {
    const kind = pick(kinds, next());
    out.push(synthRecord(next, kind));
  }
  return out;
}

// --- THE CROWN INVARIANT: chaff must never contain the owner's real data ----

// flatten any record to a string of its values, for scanning. Total: circular refs, toxic getters,
// and exotic types (BigInt/symbol) never throw — a value that cannot be read contributes nothing.
function flattenToString(x, depth, seen) {
  const d = Number.isFinite(depth) ? depth : 0;
  // depth cap: a backstop to the seen-set below so a cycle or deep nest can never spin forever
  if (d > 20) return '';
  if (x === null || x === undefined) return '';
  if (typeof x !== 'object') return S(x);
  const s = seen instanceof Set ? seen : new Set();
  if (s.has(x)) return '';                     // already on the path -> a cycle -> stop
  s.add(x);
  const parts = [];
  let keys;
  try { keys = Array.isArray(x) ? x.map((_, i) => i) : Object.keys(x).sort(); } catch { keys = []; }
  for (const k of keys) {
    let v;
    try { v = x[k]; } catch { continue; }      // a toxic getter contributes nothing, never throws
    parts.push(flattenToString(v, d + 1, s));
  }
  s.delete(x);
  return parts.join(' ');
}

// Scan ONE record for any of the owner's real, forbidden tokens (names/numbers/emails they supply).
// Returns {safe, hits}. Case-insensitive; blank/whitespace forbidden entries are ignored (never match all).
export function piiScan(record, forbidden) {
  const hay = flattenToString(record).toLowerCase();
  const list = Array.isArray(forbidden) ? forbidden : [];
  const hits = [];
  for (const t of list) {
    if (typeof t !== 'string') continue;
    const needle = t.trim().toLowerCase();
    if (needle.length === 0) continue;          // a blank forbidden token must NOT match everything
    if (hay.includes(needle)) hits.push(t);
  }
  return { safe: hits.length === 0, hits };
}

// Generate chaff and PROVE it PII-free: keep only records that pass piiScan, and report how many were
// rejected (should be 0 — the vocabulary is synthetic — but the guarantee is proven, not assumed).
export function generateSafeChaff(seed, forbidden, opts) {
  const all = generateChaff(seed, opts);
  const kept = [];
  let rejected = 0;
  for (const r of all) {
    if (piiScan(r, forbidden).safe) kept.push(r);
    else rejected++;
  }
  return { records: kept, generated: all.length, rejected, safe: rejected === 0 };
}

// --- provable-synthetic marker (owner-only) ---------------------------------
// A per-record tag derivable ONLY from the owner's secret key. The owner can always separate their chaff
// from real data; the collector, without the key, cannot. Hash injected (string -> hex).
export function synthTag(record, key, hashFn) {
  if (typeof hashFn !== 'function') return '';
  return hashFn('chaff:' + S(key) + ':' + canon(record)).slice(0, 16);
}
export function isOurs(record, tag, key, hashFn) {
  if (typeof tag !== 'string' || tag.length === 0) return false;
  return synthTag(record, key, hashFn) === tag;
}

// --- canary token (the trap) ------------------------------------------------
// A booby-trapped fake credential. Seeded in the chaff, it looks like a real service login. If the
// collector ever ACTS on it (tries the login), the token identifies which collector took the bait.
export function canaryToken(seed, key, hashFn) {
  const next = rng(seedFrom(S(seed)));
  const user = 'svc_' + synthName(next).toLowerCase();
  const host = pick(HOSTS, next());
  const token = typeof hashFn === 'function' ? hashFn('canary:' + S(key) + ':' + user).slice(0, 12) : '';
  return { kind: 'credential', user, host, token };
}
export function isCanary(cred, key, hashFn) {
  if (!cred || typeof cred !== 'object' || cred.kind !== 'credential') return false;
  if (typeof hashFn !== 'function') return false;
  const expected = hashFn('canary:' + S(key) + ':' + S(cred.user)).slice(0, 12);
  return expected.length > 0 && cred.token === expected;
}

// --- the weapon, quantified (like the-toll's asymmetry) ---------------------

// What fraction of what the collector pulled is REAL. Lower = the real signal is better buried.
export function credibility(opts) {
  const o = obj(opts);
  const real = Math.max(0, num(o.real, 0));
  const chaff = Math.max(0, num(o.chaff, 0));
  const total = real + chaff;
  return total > 0 ? real / total : 0;
}

// The cost the chaff imposes on the collector's back-end: every record must be parsed and stored, but
// the chaff fraction is pure waste. Returns the totals plus the wasted share — the induced tax.
export function collectorBurden(opts) {
  const o = obj(opts);
  const real = Math.max(0, num(o.real, 0));
  const chaff = Math.max(0, num(o.chaff, 0));
  const parseCostEach = Math.max(0, num(o.parseCostEach, 0.0001));
  const storeCostEach = Math.max(0, num(o.storeCostEach, 0.00001));
  const total = real + chaff;
  const per = parseCostEach + storeCostEach;
  return {
    records: total,
    cost: total * per,
    wastedCost: chaff * per,
    wastedFraction: total > 0 ? chaff / total : 0,
  };
}

// --- helpers (total, defensive) --------------------------------------------
function obj(x) { return (x && typeof x === 'object') ? x : {}; }
function num(x, d) {
  const n = typeof x === 'number' ? x : Number(x);
  return Number.isFinite(n) ? n : d;
}
function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
}
function clampCount(x, d) {
  const n = num(x, d);
  const i = Math.floor(n);
  if (i < 0) return 0;
  if (i > 100000) return 100000;   // total: never allocate unboundedly
  return i;
}
function S(x) {
  try { return String(x); } catch { return ''; }
}
// stable stringification (sorted keys) so a record's tag is content-addressed. Total: BigInt, symbols,
// circular refs and toxic getters all resolve to a safe token instead of throwing.
function canon(x, depth, seen) {
  const d = Number.isFinite(depth) ? depth : 0;
  if (d > 20) return '"…"';
  if (x === null || typeof x !== 'object') {
    try { const j = JSON.stringify(x); return typeof j === 'string' ? j : S(x); } catch { return S(x); }
  }
  const s = seen instanceof Set ? seen : new Set();
  if (s.has(x)) return '"∞"';                  // circular -> a fixed token, never infinite recursion
  s.add(x);
  let out;
  if (Array.isArray(x)) {
    out = '[' + x.map((v) => canon(v, d + 1, s)).join(',') + ']';
  } else {
    let keys;
    try { keys = Object.keys(x).sort(); } catch { keys = []; }
    const pairs = [];
    for (const k of keys) {
      let v;
      try { v = x[k]; } catch { continue; }
      pairs.push(JSON.stringify(k) + ':' + canon(v, d + 1, s));
    }
    out = '{' + pairs.join(',') + '}';
  }
  s.delete(x);
  return out;
}
