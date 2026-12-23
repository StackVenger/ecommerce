import { InjectQueue } from '@nestjs/bull';
import { Injectable, Logger } from '@nestjs/common';
import { Queue } from 'bull';

const TIMEOUT_MS = 1500;

export type RedisClient = Queue['client'];

/**
 * Redis through the connection the job queue already has. A command that
 * fails or hangs gives null, and the caller uses its database fallback: a
 * Redis outage must not stop customers from ordering.
 */
@Injectable()
export class SecurityRedisService {
  private readonly logger = new Logger(SecurityRedisService.name);

  constructor(@InjectQueue('email') private readonly queue: Queue) {}

  async run<T>(work: (client: RedisClient) => Promise<T>): Promise<{ value: T } | null> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const value = await Promise.race([
        work(this.queue.client),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS);
        }),
      ]);
      return { value };
    } catch (err) {
      this.logger.error(`Redis is not available: ${(err as Error).message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
