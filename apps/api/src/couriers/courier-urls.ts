import { lookup } from 'dns/promises';
import { BlockList, isIP } from 'net';

import { BadRequestException } from '@nestjs/common';

import type { CourierName } from '@prisma/client';

/** Where a courier's API lives, without a slash at the end. */
export interface CourierUrls {
  baseUrl: string;
  /** Pathao only: its customer history is on another host than its login. */
  historyBaseUrl: string;
}

export type UrlField = keyof CourierUrls;

export const DEFAULT_COURIER_URLS: Record<CourierName, CourierUrls> = {
  PATHAO: {
    baseUrl: 'https://api-hermes.pathao.com/aladdin/api/v1',
    historyBaseUrl: 'https://merchant.pathao.com/api/v1',
  },
  STEADFAST: { baseUrl: 'https://portal.packzy.com/api/v1', historyBaseUrl: '' },
};

/** The addresses each courier has. */
export const COURIER_URL_FIELDS: Record<CourierName, UrlField[]> = {
  PATHAO: ['baseUrl', 'historyBaseUrl'],
  STEADFAST: ['baseUrl'],
};

type SavedUrls = Partial<Record<UrlField, string | null>> | null | undefined;

/** The addresses to call: the saved ones, else the built-in ones. */
export function courierUrls(courier: CourierName, saved: SavedUrls): CourierUrls {
  const standard = DEFAULT_COURIER_URLS[courier];
  return {
    baseUrl: saved?.baseUrl || standard.baseUrl,
    historyBaseUrl: saved?.historyBaseUrl || standard.historyBaseUrl,
  };
}

/**
 * Checks an address typed by an admin. The courier keys are sent to it, so it
 * must be https and a public host name: never an IP address or a name from the
 * server's own network.
 */
export function cleanBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new BadRequestException(
      'Enter the full base URL, for example https://portal.packzy.com/api/v1',
    );
  }
  if (url.protocol !== 'https:') {
    throw new BadRequestException('The base URL must start with https://');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new BadRequestException('The base URL can only have a host and a path.');
  }
  let host: string;
  try {
    // Read again without the dots at the end: "127.0.0.1.." is an IP address too.
    host = new URL(`https://${url.hostname.replace(/\.+$/, '')}`).hostname;
  } catch {
    throw new BadRequestException('The base URL must use a public website address.');
  }
  const isPrivateName = !host.includes('.') || /\.(local|localhost|internal|lan|home)$/.test(host);
  if (isIP(host) || host.startsWith('[') || isPrivateName) {
    throw new BadRequestException('The base URL must use a public website address.');
  }
  return `https://${host}${url.port ? `:${url.port}` : ''}${url.pathname.replace(/\/+$/, '')}`;
}

const PRIVATE_NETWORKS = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE_NETWORKS.addSubnet(net, prefix, 'ipv4');
}

/** False for loopback, private, link-local and other addresses not on the internet. */
export function isPublicAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  const ip = mapped ?? address;
  if (isIP(ip) === 4) {
    return !PRIVATE_NETWORKS.check(ip, 'ipv4');
  }
  // Public IPv6 is 2000::/3; everything else is local, mapped or reserved.
  return isIP(ip) === 6 && /^[23][0-9a-f]{3}:/i.test(ip);
}

const BUILT_IN_HOSTS = new Set(
  Object.values(DEFAULT_COURIER_URLS)
    .flatMap((urls) => [urls.baseUrl, urls.historyBaseUrl])
    .filter(Boolean)
    .map((url) => new URL(url).hostname),
);

/**
 * True when an address may be called: a public name can still point into the
 * server's own network, so a host set by an admin is looked up before each call.
 */
export async function pointsToPublicHost(url: string): Promise<boolean> {
  const { hostname } = new URL(url);
  if (BUILT_IN_HOSTS.has(hostname)) {
    return true;
  }
  const found = await lookup(hostname, { all: true });
  return found.length > 0 && found.every(({ address }) => isPublicAddress(address));
}

/** Hosts in `next` that neither the current nor the built-in addresses use. */
export function newHosts(courier: CourierName, current: CourierUrls, next: CourierUrls): string[] {
  const hosts = (urls: CourierUrls) =>
    COURIER_URL_FIELDS[courier].map((field) => new URL(urls[field]).host);
  const known = new Set([...hosts(current), ...hosts(DEFAULT_COURIER_URLS[courier])]);
  return hosts(next).filter((host) => !known.has(host));
}
