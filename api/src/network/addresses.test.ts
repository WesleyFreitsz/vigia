import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPublicAddress } from './addresses.js';
import { isAllowedUrl } from './guarded-request.js';

const refused = {
  'loopback IPv4': ['127.0.0.1', '127.8.9.10', '0.0.0.0'],
  'rede privada': ['10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', '100.64.0.1'],
  'link-local': ['169.254.1.1', 'fe80::1'],
  'metadados de nuvem': ['169.254.169.254', '100.100.100.200', '168.63.129.16', 'fd00:ec2::254'],
  'multicast e reservado': ['224.0.0.1', '240.0.0.1', '255.255.255.255', 'ff02::1'],
  'loopback IPv6': ['::1', '::'],
  'IPv4 dentro de IPv6': ['::ffff:127.0.0.1', '::ffff:a00:1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001::1'],
  'rede privada IPv6': ['fc00::1', 'fd12:3456::1'],
};

for (const [name, addresses] of Object.entries(refused)) {
  test(`recusa ${name}`, () => {
    for (const address of addresses) assert.equal(isPublicAddress(address), false, address);
  });
}

test('aceita endereço público', () => {
  for (const address of ['1.1.1.1', '172.32.0.1', '200.147.3.157', '2606:4700::1111', '2800:3f0:4001::']) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('recusa endereço interno disfarçado na URL, outro protocolo e senha embutida', () => {
  for (const url of [
    'http://2130706433/',
    'http://0x7f.1/',
    'http://017700000001/',
    'http://[::ffff:127.0.0.1]/',
    'http://localhost:3107/',
    'http://169.254.169.254/latest/meta-data/',
    'file:///etc/passwd',
    'ftp://example.com/',
    'https://admin:senha@example.com/',
  ]) {
    assert.equal(isAllowedUrl(new URL(url)), false, url);
  }
  assert.equal(isAllowedUrl(new URL('https://example.com/saude')), true);
});
