import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';

const reserved = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) reserved.addSubnet(address, bits);
for (const [address, bits] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
]) reserved.addSubnet(address, bits, 'ipv6');

const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

export function publicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !reserved.check(address);
  return family === 6 && globalV6.check(address, 'ipv6') && !reserved.check(address, 'ipv6');
}

function publicLookup(host, options, callback) {
  lookup(host, { family: options.family, all: true }, (error, results) => {
    if (error) return callback(error);
    const answer = results.find(({ address }) => publicAddress(address));
    if (!answer) return callback(new Error('No public address for link host'));
    callback(null, answer.address, answer.family);
  });
}

// Use the checked lookup for the actual socket, including each redirect.
// Resolving once and then calling fetch would allow it to resolve again.
export async function publicLinkResponse(input, { signal, headers }) {
  let url = new URL(input);
  for (let hops = 0; hops <= 10; hops += 1) {
    const transport = url.protocol === 'https:' ? https : url.protocol === 'http:' ? http : null;
    const host = url.hostname.replace(/^\[|\]$/gu, '');
    if (!transport || url.username || url.password || (isIP(host) && !publicAddress(host))) {
      throw new Error('Expected a public HTTP(S) link without credentials');
    }
    const response = await new Promise((resolve, reject) => {
      const request = transport.get(url, {
        signal, headers, lookup: publicLookup, autoSelectFamily: false, agent: false,
      }, result => {
        const { statusCode: status, headers: { location } } = result;
        result.destroy();
        resolve({ status, location });
      });
      request.on('error', reject);
    });
    if (![301, 302, 303, 307, 308].includes(response.status) || !response.location) return response;
    url = new URL(response.location, url);
  }
  throw new Error('Too many public link redirects');
}
