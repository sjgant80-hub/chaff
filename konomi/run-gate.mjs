// run-gate.mjs — proof-of-play for CHAFF. The weapon is the asymmetry (cheap decoys, expensive to
// ingest) AND the crown invariant (chaff can NEVER carry the owner's real PII). So the gate mutation-
// tests the LOGIC (kernel/chaff.mjs) and fuzzes every boundary function — no hostile input may throw,
// and (mutation-tested) the PRNG determinism, the PII scan, the marker and the cost model actually hold.
import { runMutations, fuzz } from './witness.mjs';
import {
  seedFrom, rng, synthName, synthRecord, generateChaff,
  piiScan, generateSafeChaff, synthTag, isOurs,
  canaryToken, isCanary, credibility, collectorBurden,
} from '../kernel/chaff.mjs';

const TEST = ['node', '--test', 'test/chaff.test.mjs'];
let clean = true;

for (const src of ['kernel/chaff.mjs']) {
  console.log(`── mutation gate (${src}) ─────`);
  const r = runMutations(src, { testCmd: TEST });
  if (r.baselineFailed) { console.log('  BASELINE RED —', r.reason); clean = false; continue; }
  const ig = r.ignored.length ? ` (+${r.ignored.length} baselined)` : '';
  console.log(`  ${src}: ${r.killed}/${r.total} killed  score=${r.score}${ig}  ${r.clean ? 'CLEAN' : 'THEATRE'}`);
  for (const s of r.survived) console.log(`     SURVIVED L${s.line}  ${s.mutation}  | ${s.snippet}`);
  clean = clean && r.clean;
}

console.log('\n── fuzz gate (a hostile input must never crash the generator) ──');
const H = (s) => 'deadbeefcafe' + (String(s).length % 16).toString(16);
for (const [name, fn] of Object.entries({
  'seedFrom':        (x) => seedFrom(x),
  'rng':             (x) => rng(x)(),
  'synthName':       (x) => synthName(x),
  'synthRecord':     (x) => synthRecord(rng(7), x),
  'generateChaff':   (x) => generateChaff(x, x),
  'piiScan':         (x) => piiScan(x, x),
  'generateSafeChaff': (x) => generateSafeChaff(x, x, x),
  'synthTag':        (x) => synthTag(x, x, H),
  'isOurs':          (x) => isOurs(x, x, x, H),
  'canaryToken':     (x) => canaryToken(x, x, H),
  'isCanary':        (x) => isCanary(x, x, H),
  'credibility':     (x) => credibility(x),
  'collectorBurden': (x) => collectorBurden(x),
})) {
  const f = await fuzz(fn);
  console.log(`  ${name}: ${f.neverThrows ? 'never throws — OK' : 'THREW on ' + f.throwsOn.map((t) => t.input).join(', ')}`);
  clean = clean && f.neverThrows;
}

console.log(clean ? '\n=== ALL CLEAN ===' : '\n=== SURVIVORS / THROWS REMAIN ===');
process.exit(clean ? 0 : 1);
