import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertPublicHost, isBlockedAddress } from './public-host';

test('internal addresses are blocked', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.18.0.4', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', 'x']) {
    assert.equal(isBlockedAddress(ip), true, ip);
  }
});

test('public addresses are allowed', () => {
  for (const ip of ['1.1.1.1', '172.32.0.1', '2606:4700::1111']) assert.equal(isBlockedAddress(ip), false, ip);
});

test('odd spellings of loopback and other protocols are refused', async () => {
  for (const u of ['http://2130706433/', 'http://0x7f.1/', 'http://[::1]:6379/', 'http://localhost:4000/', 'ftp://1.1.1.1/']) {
    await assert.rejects(assertPublicHost(new URL(u)), Error, u);
  }
});
