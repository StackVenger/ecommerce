import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

/** One person opening the same product or repeating a search within this window counts once. */
const REPEAT_WINDOW_MS = 30 * 60 * 1000;

/** Crawlers, link previews and headless browsers are not shoppers. */
const BOT_UA =
  /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|whatsapp|telegram|curl|wget|python|axios|node-fetch/i;

export interface Visitor {
  /** Signed-in user, if any. */
  userId?: string | null;
  role?: string | null;
  /** Random id the browser keeps for anonymous visitors. */
  visitorId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Records what shoppers do in the browser (product views, searches) for the
 * admin analytics page. Product pages and search results are served from a
 * cache, so the API never sees most visits unless the browser reports them.
 */
@Injectable()
export class TrackingService {
  private readonly logger = new Logger(TrackingService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Staff browsing the shop and bots never count. */
  private ignored(v: Visitor): boolean {
    return (
      v.role === 'ADMIN' || v.role === 'SUPER_ADMIN' || !v.userAgent || BOT_UA.test(v.userAgent)
    );
  }

  /** Who this is, for spotting repeats: the account, else the browser, else the IP. */
  private who(
    v: Visitor,
  ): { userId: string } | { sessionId: string } | { ipAddress: string } | null {
    if (v.userId) {
      return { userId: v.userId };
    }
    if (v.visitorId) {
      return { sessionId: v.visitorId };
    }
    return v.ip ? { ipAddress: v.ip } : null;
  }

  /** Returns true when the view was counted. */
  async recordView(productId: string, v: Visitor): Promise<boolean> {
    if (this.ignored(v)) {
      return false;
    }
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, status: true },
    });
    if (!product || (product.status !== 'ACTIVE' && product.status !== 'OUT_OF_STOCK')) {
      return false;
    }
    const who = this.who(v);
    if (who) {
      const recent = await this.prisma.productViewEvent.findFirst({
        where: { productId, ...who, createdAt: { gte: new Date(Date.now() - REPEAT_WINDOW_MS) } },
        select: { id: true },
      });
      if (recent) {
        return false;
      }
    }
    await this.prisma.$transaction([
      this.prisma.productViewEvent.create({
        data: {
          productId,
          userId: v.userId ?? null,
          sessionId: v.visitorId ?? null,
          ipAddress: v.ip ?? null,
        },
      }),
      // The all-time counter used for "popular" sorting.
      this.prisma.product.update({
        where: { id: productId },
        data: { viewCount: { increment: 1 } },
      }),
    ]);
    return true;
  }

  /** Returns true when the search was counted. */
  async recordSearch(term: string, resultsCount: number, v: Visitor): Promise<boolean> {
    const trimmed = term.trim().toLowerCase().slice(0, 100);
    if (!trimmed || this.ignored(v)) {
      return false;
    }
    const who = this.who(v);
    const repeatKey = who && ('ipAddress' in who ? null : who);
    if (repeatKey) {
      const recent = await this.prisma.searchLog.findFirst({
        where: {
          term: trimmed,
          ...repeatKey,
          createdAt: { gte: new Date(Date.now() - REPEAT_WINDOW_MS) },
        },
        select: { id: true },
      });
      if (recent) {
        return false;
      }
    }
    await this.prisma.searchLog.create({
      data: {
        term: trimmed,
        resultsCount: Math.max(0, Math.floor(resultsCount) || 0),
        userId: v.userId ?? null,
        sessionId: v.visitorId ?? null,
      },
    });
    return true;
  }
}
