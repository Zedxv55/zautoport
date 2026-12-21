import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateTikTokChunks } from './publishers.ts';

test('calculateTikTokChunks uses single chunk for small files', () => {
  const res = calculateTikTokChunks(3 * 1024 * 1024);
  assert.equal(res.totalChunkCount, 1);
  assert.equal(res.chunkSize, 3 * 1024 * 1024);
  assert.deepEqual(res.ranges, [{ start: 0, end: 3 * 1024 * 1024 - 1 }]);
});

test('calculateTikTokChunks declares the exact size for a 7 MB file', () => {
  const size = 7 * 1024 * 1024;
  assert.equal(calculateTikTokChunks(size).chunkSize, size);
});

test('calculateTikTokChunks merges trailing bytes into final chunk per TikTok v2 spec', () => {
  const size = 25 * 1024 * 1024 + 512; // 25 MB + 512 bytes
  const res = calculateTikTokChunks(size);
  assert.equal(res.totalChunkCount, 2); // floor(25MB / 10MB) = 2
  assert.deepEqual(res.ranges, [
    { start: 0, end: 10 * 1024 * 1024 - 1 },
    { start: 10 * 1024 * 1024, end: size - 1 },
  ]);
});
