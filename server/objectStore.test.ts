import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorization, presignedQuery } from './objectStore.ts';

// Examples published in the AWS Signature V4 guide for S3.
const base = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', host: 'examplebucket.s3.amazonaws.com', amz: '20130524T000000Z' };

test('presigned query matches the AWS example', () => {
  const q = presignedQuery({ ...base, method: 'GET', path: '/test.txt', seconds: 86400 });
  assert.ok(q.includes('X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404'));
});

test('authorization header matches the AWS example with a Range header', () => {
  const header = authorization({
    ...base, method: 'GET', path: '/test.txt',
    headers: { host: base.host, range: 'bytes=0-9', 'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'x-amz-date': base.amz },
    payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  });
  assert.ok(header.endsWith('Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'));
});
