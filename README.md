# chaff

**▶ Live: https://sjgant80-hub.github.io/chaff/**

Opt-in, provable **counter-surveillance decoy generation** — [the toll](https://github.com/sjgant80-hub/the-toll), inverted.

You cannot un-send what on-device spyware already stole, and you cannot reach into its exfiltration pipe. But you *can* seed your **own** device with plausible **synthetic decoys** ("chaff") that a resident spyware forwards for you — burying your real signal in noise, exploding the collector's ingestion cost, and springing canary traps. The collector's back-end must parse everything it pulls, unattended, at scale — the same **volume economics** the toll taxes in scrapers.

- **Opt-in, owner-installed — never a worm.** Nothing here sends, installs, or targets another device. It is a local generator; scale comes from *adoption*, not infection.
- **The crown invariant (proven, not assumed):** chaff can **never** contain your real data. Every record is scanned PII-free against your own forbidden list before it is kept.
- **Provably synthetic:** a per-record marker derivable only from your key lets *you* always tell your chaff from real data; the collector cannot.
- **Canary tokens:** fake credentials that fingerprint any collector who acts on them.

## Honest scope (the two walls it does not cross)

1. It does **not** recover an already-leaked secret — it degrades the collector's *aggregate* operation and *future* collection, not one past read.
2. It is **not** a shield against on-device spyware itself — malware running *as you* reads your screen directly. That is the hard wall ([plainsight](https://github.com/sjgant80-hub/plainsight): *no software beats an owned device*). Chaff poisons the exfiltrated *stream*, it does not clean the phone.

## Proof-of-play

- `node --test test/chaff.test.mjs` — the tests
- `node konomi/run-gate.mjs` — the witness mutation gate: **CLEAN 48/59 killed**, +11 reviewed-equivalents, fuzz never-throws
- The [live page](https://sjgant80-hub.github.io/chaff/) imports the same `kernel/chaff.mjs` the tests run against — nothing is mocked.

Companion to [plainsight](https://github.com/sjgant80-hub/plainsight) (the hard wall) and [the toll](https://github.com/sjgant80-hub/the-toll) (the same asymmetry, pointed the other way).

_MIT · part of the sovereign mesh._
