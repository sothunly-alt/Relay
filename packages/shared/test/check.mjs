import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  API_ROUTES,
  MAX_UPLOAD_BYTES,
  UPLOAD_PART_SIZE_BYTES,
  isSafeStorageKey,
  isVideoMimeType,
  masterStorageKey,
  proxyStorageKey,
  subtitleStorageKey,
  telegramMiniAppLink,
  thumbStorageKey,
  toWebVtt,
  completeUploadSchema,
  uploadPartCount,
  validateTelegramInitData,
} from '@relay/shared';

assert.equal(uploadPartCount(1), 1);
assert.equal(uploadPartCount(UPLOAD_PART_SIZE_BYTES), 1);
assert.equal(uploadPartCount(UPLOAD_PART_SIZE_BYTES + 1), 2);
const r2UploadId = 'A'.repeat(343);
assert.equal(completeUploadSchema.safeParse({
  versionId: 'f0ca7fed-c8ec-4355-83ce-69f7a1007acc',
  uploadId: r2UploadId,
  parts: [{ partNumber: 1, etag: '"c75e589af87776d831a9dbfcfc5c2934"' }],
}).success, true);
assert.equal(MAX_UPLOAD_BYTES > UPLOAD_PART_SIZE_BYTES, true);
assert.equal(isVideoMimeType('video/mp4'), true);
assert.equal(isVideoMimeType('text/plain'), false);

const projectId = '22222222-2222-4222-8222-222222222201';
const versionId = '55555555-5555-4555-8555-555555555501';
assert.equal(masterStorageKey(projectId, versionId), `projects/${projectId}/versions/${versionId}/source`);
assert.equal(proxyStorageKey(projectId, versionId).endsWith('/proxy.mp4'), true);
assert.equal(thumbStorageKey(projectId, versionId).endsWith('/thumb.jpg'), true);
assert.equal(subtitleStorageKey(projectId, versionId, 'en').endsWith('/subtitles/en.vtt'), true);
assert.equal(isSafeStorageKey(masterStorageKey(projectId, versionId)), true);
assert.equal(isSafeStorageKey('../etc/passwd'), false);
assert.equal(isSafeStorageKey('projects/../secret'), false);

const vtt = toWebVtt('1\n00:00:01,000 --> 00:00:02,000\nHi\n', 'srt');
assert.match(vtt, /^WEBVTT/);
assert.match(vtt, /00:00:01\.000 --> 00:00:02\.000/);
assert.doesNotMatch(vtt, /^1$/m);
const numericCaption = toWebVtt('1\n00:00:01,000 --> 00:00:02,000\n42\n\n2\n00:00:03,000 --> 00:00:04,000\nBye\n', 'srt');
assert.match(numericCaption, /^42$/m);
assert.doesNotMatch(numericCaption, /^2$/m);
assert.equal(toWebVtt('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n', 'vtt').startsWith('WEBVTT'), true);
assert.throws(() => toWebVtt('not a caption file', 'vtt'));
assert.equal(API_ROUTES.playback(versionId), `/api/playback/${versionId}`);
assert.equal(API_ROUTES.telegramMiniApp, '/api/auth/telegram-mini-app');
assert.equal(telegramMiniAppLink('relay_bot', 'babc'), 'https://t.me/relay_bot?startapp=babc');

const botToken = '123456:TESTTOKEN';
const user = JSON.stringify({ id: 42, username: 'reviewer_one', first_name: 'Rev' });
const authDate = 1_800_000_000;
const fields = { auth_date: String(authDate), query_id: 'AAE', user };
const dataCheck = Object.keys(fields)
  .sort()
  .map((key) => `${key}=${fields[key]}`)
  .join('\n');
const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
const hash = createHmac('sha256', secret).update(dataCheck).digest('hex');
const initData = new URLSearchParams({ ...fields, hash }).toString();
const session = validateTelegramInitData(initData, botToken, authDate + 10);
assert.equal(session.user.id, 42);
assert.equal(session.user.username, 'reviewer_one');
assert.throws(() => validateTelegramInitData(initData, 'wrong-token', authDate + 10));
assert.throws(() => validateTelegramInitData(initData, botToken, authDate + 60 * 60 * 25));

console.log('shared checks passed');
