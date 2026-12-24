import { randomBytes } from 'crypto';

import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

import { USER_SIGNED_OUT_EVENT } from '../auth/signed-out.event';

import type { Response } from 'express';

/** A stream ticket is good for one connection, within this time. */
const TICKET_TTL_MS = 60_000;
/** Keeps idle connections open through nginx (60 s read timeout) and browsers. */
const HEARTBEAT_MS = 20_000;
/** A browser waits this long before reconnecting after a drop. */
const RETRY_MS = 5_000;

/**
 * Live notifications for the admin panel over Server-Sent Events.
 *
 * Browsers' EventSource cannot send an Authorization header, so an admin
 * first asks for a short-lived, single-use ticket with their normal login,
 * then opens the stream with it. The JWT never appears in a URL or log.
 * Connections live in this process (the API runs as one container).
 */
@Injectable()
export class NotificationsStreamService implements OnModuleDestroy {
  private readonly logger = new Logger(NotificationsStreamService.name);
  private readonly tickets = new Map<string, { userId: string; expires: number }>();
  private readonly clients = new Map<string, Set<Response>>();
  private readonly heartbeat: NodeJS.Timeout;

  constructor() {
    this.heartbeat = setInterval(() => this.ping(), HEARTBEAT_MS);
    this.heartbeat.unref?.();
  }

  onModuleDestroy(): void {
    clearInterval(this.heartbeat);
    for (const set of this.clients.values()) {
      for (const res of set) {
        res.end();
      }
    }
    this.clients.clear();
  }

  issueTicket(userId: string): string {
    const now = Date.now();
    for (const [t, v] of this.tickets) {
      if (v.expires < now) {
        this.tickets.delete(t);
      }
    }
    const ticket = randomBytes(24).toString('base64url');
    this.tickets.set(ticket, { userId, expires: now + TICKET_TTL_MS });
    return ticket;
  }

  /** The user the ticket was issued to, or null if unknown, used or expired. */
  redeem(ticket: string | undefined): string | null {
    if (!ticket) {
      return null;
    }
    const entry = this.tickets.get(ticket);
    this.tickets.delete(ticket);
    return entry && entry.expires >= Date.now() ? entry.userId : null;
  }

  /** Turn the response into an event stream for this user until the browser leaves. */
  open(userId: string, res: Response, onClose: (cb: () => void) => void): void {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    // nginx: pass each event through at once instead of buffering it.
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    res.write(`retry: ${RETRY_MS}\n\n`);
    res.write('event: ready\ndata: {}\n\n');

    let set = this.clients.get(userId);
    if (!set) {
      set = new Set();
      this.clients.set(userId, set);
    }
    set.add(res);
    onClose(() => {
      const current = this.clients.get(userId);
      current?.delete(res);
      if (current && current.size === 0) {
        this.clients.delete(userId);
      }
    });
  }

  /** Send an event to every open tab of these users. Returns how many tabs got it. */
  send(userIds: string[], event: string, data: unknown): number {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    let delivered = 0;
    for (const id of userIds) {
      for (const res of this.clients.get(id) ?? []) {
        try {
          res.write(frame);
          delivered++;
        } catch (err) {
          this.logger.warn(`Could not push to a stream: ${(err as Error).message}`);
        }
      }
    }
    return delivered;
  }

  /**
   * Signed out everywhere: close the user's streams and drop unused tickets.
   * Their open admin pages then ask for a new ticket, are refused, and go to
   * the login page.
   */
  @OnEvent(USER_SIGNED_OUT_EVENT)
  closeUser(userId: string): void {
    for (const [ticket, entry] of this.tickets) {
      if (entry.userId === userId) {
        this.tickets.delete(ticket);
      }
    }
    const open = this.clients.get(userId);
    this.clients.delete(userId);
    for (const res of open ?? []) {
      res.end();
    }
  }

  /** Open connections, for tests and diagnostics. */
  connectionCount(): number {
    let n = 0;
    for (const set of this.clients.values()) {
      n += set.size;
    }
    return n;
  }

  private ping(): void {
    for (const set of this.clients.values()) {
      for (const res of set) {
        try {
          res.write(': ping\n\n');
        } catch {
          // the close handler removes it
        }
      }
    }
  }
}
