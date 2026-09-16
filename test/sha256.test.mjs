import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256 } from '../kernel/sha256.mjs';

// A hash is validated by known-answer vectors + cross-check, not by mutation.
test('standard SHA-256 vectors', () => {
  assert.equal(sha256(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(sha256('The quick brown fox jumps over the lazy dog'),
    'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592');
});

test('matches node:crypto across ascii, utf-8, and long inputs', () => {
  for (let i = 0; i < 300; i++) {
    const s = `page-${i}:☺-éü-${'x'.repeat(i % 130)}`;
    assert.equal(sha256(s), createHash('sha256').update(s, 'utf8').digest('hex'), `mismatch at ${i}`);
  }
});
