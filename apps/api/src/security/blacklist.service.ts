import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SecurityBlacklistEntry, SecurityBlacklistType } from '@prisma/client';

import { AddBlacklistDto, BlacklistQueryDto, UpdateBlacklistDto } from './dto/security-admin.dto';
import { normalizeIp } from './identity';
import { Actor, SecurityEventsService } from './security-events.service';
import { normalizeBdPhone } from '../common/bd-phone';
import { PrismaService } from '../prisma/prisma.service';

const DEVICE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const LABEL: Record<SecurityBlacklistType, string> = {
  PHONE: 'Phone',
  IP: 'IP address',
  DEVICE: 'Device',
};

/** The stored form of a blocked value, or null when it is not a valid one. */
export function normalizeBlacklistValue(type: SecurityBlacklistType, raw: string): string | null {
  switch (type) {
    case 'PHONE':
      return normalizeBdPhone(raw);
    case 'IP':
      return normalizeIp(raw);
    case 'DEVICE': {
      const id = raw.trim().toLowerCase();
      return DEVICE_ID.test(id) ? id : null;
    }
  }
}

const inForce = (): Prisma.SecurityBlacklistEntryWhereInput => ({
  isActive: true,
  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
});

const isInForce = (row: SecurityBlacklistEntry): boolean =>
  row.isActive && (!row.expiresAt || row.expiresAt.getTime() > Date.now());

@Injectable()
export class BlacklistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: SecurityEventsService,
  ) {}

  /** The restriction that applies to this customer now, if any. */
  findMatch(who: { phones: string[]; ip: string | null; deviceId: string | null }) {
    const match: Prisma.SecurityBlacklistEntryWhereInput[] = [
      { type: 'PHONE', value: { in: who.phones } },
      ...(who.ip ? [{ type: 'IP' as const, value: who.ip }] : []),
      ...(who.deviceId ? [{ type: 'DEVICE' as const, value: who.deviceId }] : []),
    ];
    return this.prisma.securityBlacklistEntry.findFirst({
      where: { AND: [inForce(), { OR: match }] },
    });
  }

  async list(query: BlacklistQueryDto) {
    const { page, limit } = query;
    const now = new Date();
    const where: Prisma.SecurityBlacklistEntryWhereInput = {
      ...(query.type ? { type: query.type as SecurityBlacklistType } : {}),
      ...(query.search ? { value: { contains: this.searchTerm(query.search) } } : {}),
      AND: [
        query.status === 'ended'
          ? { OR: [{ isActive: false }, { expiresAt: { lte: now } }] }
          : inForce(),
      ],
    };
    const [rows, total] = await Promise.all([
      this.prisma.securityBlacklistEntry.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.securityBlacklistEntry.count({ where }),
    ]);
    return {
      items: rows.map((row) => ({ ...row, inForce: isInForce(row) })),
      pagination: { total, page, limit, pages: Math.ceil(total / limit) },
    };
  }

  async history(page: number, limit: number) {
    const [items, total] = await Promise.all([
      this.prisma.securityBlacklistHistory.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.securityBlacklistHistory.count(),
    ]);
    return { items, pagination: { total, page, limit, pages: Math.ceil(total / limit) } };
  }

  async add(dto: AddBlacklistDto, actor: Actor) {
    const type = dto.type as SecurityBlacklistType;
    const value = normalizeBlacklistValue(type, dto.value);
    if (!value) {
      throw new BadRequestException(
        {
          PHONE: 'Enter a valid Bangladeshi mobile number (e.g. 017XXXXXXXX).',
          IP: 'Enter a valid IP address (e.g. 103.10.20.30).',
          DEVICE: 'Enter a valid device id, as shown on the Devices tab.',
        }[type],
      );
    }
    const existing = await this.prisma.securityBlacklistEntry.findUnique({
      where: { type_value: { type, value } },
    });
    // A person's decision replaces an automatic, temporary restriction.
    if (existing && isInForce(existing) && !existing.automatic) {
      throw new ConflictException(`${LABEL[type]} ${value} is already blocked.`);
    }
    return this.save(type, value, dto.reason.trim(), this.expiry(dto.expiresAt), actor);
  }

  async update(id: string, dto: UpdateBlacklistDto, actor: Actor) {
    const row = await this.get(id);
    if (!isInForce(row)) {
      throw new BadRequestException('This restriction has ended. Add it again instead.');
    }
    const reason = dto.reason?.trim() || row.reason;
    const expiresAt = dto.expiresAt === undefined ? row.expiresAt : this.expiry(dto.expiresAt);
    const saved = await this.prisma.securityBlacklistEntry.update({
      where: { id },
      data: { reason, expiresAt, automatic: false },
    });
    await this.log('UPDATED', saved, actor);
    return saved;
  }

  async remove(id: string, actor: Actor) {
    const row = await this.get(id);
    if (!row.isActive) {
      return row;
    }
    const saved = await this.prisma.securityBlacklistEntry.update({
      where: { id },
      data: { isActive: false },
    });
    await this.log('REMOVED', saved, actor);
    return saved;
  }

  /** Temporary restriction by the fraud engine. Never shortens an existing one. */
  async restrict(
    targets: Array<{ type: SecurityBlacklistType; value: string }>,
    minutes: number,
    reason: string,
  ): Promise<void> {
    const until = new Date(Date.now() + minutes * 60_000);
    for (const { type, value } of targets) {
      const existing = await this.prisma.securityBlacklistEntry.findUnique({
        where: { type_value: { type, value } },
      });
      if (!existing || !isInForce(existing)) {
        await this.save(type, value, reason, until, null);
      }
    }
  }

  private async save(
    type: SecurityBlacklistType,
    value: string,
    reason: string,
    expiresAt: Date | null,
    actor: Actor | null,
  ) {
    const data = {
      reason,
      expiresAt,
      isActive: true,
      automatic: !actor,
      createdByName: actor?.name ?? null,
    };
    const saved = await this.prisma.securityBlacklistEntry.upsert({
      where: { type_value: { type, value } },
      update: data,
      create: { type, value, ...data },
    });
    await this.log('ADDED', saved, actor);
    return saved;
  }

  private async log(
    action: 'ADDED' | 'UPDATED' | 'REMOVED',
    row: SecurityBlacklistEntry,
    actor: Actor | null,
  ): Promise<void> {
    await this.prisma.securityBlacklistHistory.create({
      data: {
        type: row.type,
        value: row.value,
        action,
        reason: row.reason,
        expiresAt: row.expiresAt,
        actorId: actor?.id,
        actorName: actor?.name,
      },
    });
    const until = row.expiresAt
      ? `until ${row.expiresAt.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' })}`
      : 'permanent';
    const what = {
      ADDED: `blocked (${until})`,
      UPDATED: `changed (${until})`,
      REMOVED: 'unblocked',
    };
    await this.events.record(
      'BLACKLIST_CHANGE',
      `${LABEL[row.type]} ${row.value} ${what[action]}. Reason: ${row.reason}`,
      {
        phone: row.type === 'PHONE' ? row.value : undefined,
        ipAddress: row.type === 'IP' ? row.value : undefined,
        deviceId: row.type === 'DEVICE' ? row.value : undefined,
        actorId: actor?.id,
        actorName: actor?.name,
      },
    );
  }

  private async get(id: string) {
    const row = await this.prisma.securityBlacklistEntry.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException('This restriction no longer exists.');
    }
    return row;
  }

  private expiry(raw: string | null | undefined): Date | null {
    if (!raw) {
      return null;
    }
    const date = new Date(raw);
    if (date.getTime() <= Date.now()) {
      throw new BadRequestException('The end date must be in the future.');
    }
    return date;
  }

  private searchTerm(raw: string): string {
    return normalizeBdPhone(raw) ?? raw.trim().toLowerCase();
  }
}
