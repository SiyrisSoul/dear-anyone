// Optional mastering check. Decode both local recordings with the same FFmpeg
// so a splice that only *looks* correct in the packet table still gets caught.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const base = '../public/media/Tell-Me-Something-Specific';
const [original, reply] = ['.mp3', '-Reply.mp3'].map(end => fileURLToPath(new URL(base + end, import.meta.url)));
const rate = 48_000;
const frame = 2 * Float32Array.BYTES_PER_ELEMENT;
function verifyOutside(a, b, start, end) {
  assert.equal(b.length, a.length, 'same duration and size');
  assert.ok(a.subarray(0, start).equals(b.subarray(0, start)), 'unchanged before the refrain');
  assert.ok(a.subarray(end).equals(b.subarray(end)), 'unchanged after the refrain');
  assert.ok(!a.subarray(start, end).equals(b.subarray(start, end)), 'the edit is present');
}

verifyOutside(readFileSync(original), readFileSync(reply), 4_056_740, 4_657_028);
function decode(path) {
  const result = spawnSync('ffmpeg', [
    '-v', 'error', '-xerror', '-i', path, '-vn', '-ac', '2', '-ar', String(rate), '-f', 'f32le', '-',
  ], { maxBuffer: 128 * 1024 * 1024 });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr.toString());
  assert.equal(result.stdout.length, 285 * rate * frame);
  return result.stdout;
}

verifyOutside(decode(original), decode(reply), 9_083_568 * frame, 10_351_823 * frame);
console.log('PASS 285 seconds, both stereo channels identical outside 03:09.241–03:35.663');
