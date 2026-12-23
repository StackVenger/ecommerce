import { isIP } from 'net';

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
  const host = url.hostname.replace(/\.$/, '');
  const isPrivateName = !host.includes('.') || /\.(local|localhost|internal|lan|home)$/.test(host);
  if (isIP(host) || host.startsWith('[') || isPrivateName) {
    throw new BadRequestException('The base URL must use a public website address.');
  }
  return `https://${host}${url.port ? `:${url.port}` : ''}${url.pathname.replace(/\/+$/, '')}`;
}

/** Hosts in `next` that neither the current nor the built-in addresses use. */
export function newHosts(courier: CourierName, current: CourierUrls, next: CourierUrls): string[] {
  const hosts = (urls: CourierUrls) =>
    COURIER_URL_FIELDS[courier].map((field) => new URL(urls[field]).host);
  const known = new Set([...hosts(current), ...hosts(DEFAULT_COURIER_URLS[courier])]);
  return hosts(next).filter((host) => !known.has(host));
}
