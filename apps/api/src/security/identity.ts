import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { isIP } from 'net';

/** What the server knows about the browser behind a request. */
export interface ClientContext {
  /** From the trusted proxy (see `trust proxy` in main.ts), never from the body. */
  ip?: string | null;
  deviceId?: string | null;
  userAgent?: string | null;
  captchaToken?: string | null;
}

const PRIVATE_IP =
  /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)|^::1$|^f[cd]|^fe80:/i;

/** The eight groups of an IPv6 address. */
function ipv6Groups(ip: string): string[] {
  const [head = '', tail] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const missing = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array<string>(Math.max(0, missing)).fill('0'), ...right];
}

/**
 * The address limits and blacklists work on. An IPv6 customer owns a whole
 * /64 and can change address inside it at will, so that network counts as one.
 */
export function normalizeIp(raw: string | null | undefined): string | null {
  const ip = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^::ffff:(?=\d+\.)/, '')
    .replace(/%.*$/, '')
    .replace(/\/64$/, '');
  const kind = isIP(ip);
  if (kind === 4) {
    return ip;
  }
  if (kind !== 6) {
    return null;
  }
  const network = ipv6Groups(ip)
    .slice(0, 4)
    .map((g) => parseInt(g || '0', 16).toString(16))
    .join(':');
  return `${network}::/64`;
}

/** A customer's public address; null for our own network, which is nobody in particular. */
export function customerIp(raw: string | null | undefined): string | null {
  const ip = normalizeIp(raw);
  return ip && !PRIVATE_IP.test(ip) && ip !== '0:0:0:0::/64' ? ip : null;
}

/** Lower case; Gmail's dots and +tags are dropped, as they reach the same inbox. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  const email = (raw ?? '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at < 1) {
    return null;
  }
  const domain = email.slice(at + 1);
  if (domain !== 'gmail.com' && domain !== 'googlemail.com') {
    return email;
  }
  const name = email.slice(0, at).replace(/\+.*$/, '').replace(/\./g, '');
  return name ? `${name}@gmail.com` : email;
}

const sha = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 40);

/** The set of products (and options) in an order. Quantity is left out on purpose. */
export function productsHash(items: Array<{ productId: string; variantId?: string | null }>) {
  return sha(
    [...new Set(items.map((i) => `${i.productId}:${i.variantId ?? ''}`))].sort().join('|'),
  );
}

/**
 * The delivery address, ignoring case, spacing and punctuation. Null when the
 * street line is too short to tell two customers apart ("Mirpur").
 */
export function addressHash(address: {
  addressLine1?: string | null;
  area?: string | null;
  district?: string | null;
}): string | null {
  const clean = (s?: string | null) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
  const line = clean(address.addressLine1);
  return line.length < 8
    ? null
    : sha([line, clean(address.area), clean(address.district)].join('|'));
}

// ─── Device cookie ───────────────────────────────────────────────────────────

/** First-party cookie with a random id: no fingerprinting, no personal data in it. */
export const DEVICE_COOKIE = 'shop_device';
export const DEVICE_COOKIE_DAYS = 365;

const sign = (id: string, secret: string): string =>
  createHmac('sha256', `device-cookie:${secret}`).update(id).digest('hex').slice(0, 32);

export function newDeviceCookie(secret: string): { id: string; cookie: string } {
  const id = randomUUID();
  return { id, cookie: `${id}.${sign(id, secret)}` };
}

/** The device id in a Cookie header, or null when absent or not signed by us. */
export function readDeviceCookie(header: string | undefined, secret: string): string | null {
  const raw = (header ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${DEVICE_COOKIE}=`))
    ?.slice(DEVICE_COOKIE.length + 1);
  const match = /^([0-9a-f-]{36})\.([0-9a-f]{32})$/.exec(raw ?? '');
  if (!match?.[1] || !match[2]) {
    return null;
  }
  return timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(match[1], secret)))
    ? match[1]
    : null;
}
