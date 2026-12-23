import { createHash, randomUUID } from 'crypto';

import { ConflictException, Injectable } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { SecurityRedisService } from '../security/security-redis.service';

const KEY_FORMAT = /^[A-Za-z0-9_-]{16,100}$/;

/** A usable Idempotency-Key header value, or null. */
export function parseIdempotencyKey(raw: string | undefined): string | null {
  return raw && KEY_FORMAT.test(raw) ? raw : null;
}

/** Scoped to the buyer, so one customer's key never returns another's order. */
export function idempotencyHash(buyer: string, key: string): string {
  return createHash('sha256').update(`${buyer}:${key}`).digest('hex');
}

const LOCK_MS = 60_000;
const WAIT_MS = 20_000;
const POLL_MS = 150;
const UNLOCK = `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`;

/**
 * A repeated order request (double click, retry on a bad connection) returns
 * the first order. The key is stored with the order under a unique index, so
 * this holds across restarts; the Redis lock makes a simultaneous repeat wait
 * for the first one. A failed request leaves nothing behind and can be retried.
 */
@Injectable()
export class OrderIdempotencyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: SecurityRedisService,
  ) {}

  async run<T>(hash: string, create: () => Promise<T>) {
    const lock = `sec:idem:${hash}`;
    const owner = randomUUID();
    const giveUpAt = Date.now() + WAIT_MS;
    for (;;) {
      const taken = await this.redis.run((c) => c.set(lock, owner, 'PX', LOCK_MS, 'NX'));
      if (!taken || taken.value === 'OK') {
        break; // ours, or no Redis: the unique index still decides
      }
      if (Date.now() > giveUpAt) {
        throw new ConflictException('Your order is still being placed. Please wait a moment.');
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    try {
      const earlier = await this.find(hash);
      if (earlier) {
        return earlier;
      }
      try {
        return await create();
      } catch (err) {
        // Without Redis two requests can run at once: the loser gets the winner's order.
        const winner = await this.find(hash);
        if (winner) {
          return winner;
        }
        throw err;
      }
    } finally {
      await this.redis.run((c) => c.eval(UNLOCK, 1, lock, owner));
    }
  }

  private async find(hash: string) {
    const row = await this.prisma.orderSecurityAssessment.findUnique({
      where: { idempotencyKey: hash },
      select: { order: { include: { items: true } } },
    });
    return row?.order ?? null;
  }
}
