import { InjectQueue, Process, Processor } from '@nestjs/bull';
import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Job, Queue } from 'bull';

import { CourierHistoryService } from './courier-history.service';
import { ORDER_PLACED, OrderPlacedEvent } from '../notifications/notification-events';

export const COURIER_QUEUE = 'courier-history';

/** Queues a customer check for every new order. Checkout never waits for it. */
@Injectable()
export class CourierLookupScheduler {
  private readonly logger = new Logger(CourierLookupScheduler.name);

  constructor(@InjectQueue(COURIER_QUEUE) private readonly queue: Queue<{ orderId: string }>) {}

  @OnEvent(ORDER_PLACED, { async: true })
  async onOrderPlaced({ orderId }: OrderPlacedEvent): Promise<void> {
    try {
      // The job holds only the order id: no phone number is kept in Redis.
      await this.queue.add(
        'check-order',
        { orderId },
        { jobId: `order-${orderId}`, removeOnComplete: true, removeOnFail: 100 },
      );
    } catch (err) {
      this.logger.error(`Could not queue the courier check: ${(err as Error).message}`);
    }
  }
}

@Processor(COURIER_QUEUE)
export class CourierLookupProcessor {
  constructor(private readonly history: CourierHistoryService) {}

  @Process({ name: 'check-order', concurrency: 2 })
  async handle(job: Job<{ orderId: string }>): Promise<void> {
    await this.history.checkForOrder(job.data.orderId);
  }
}
