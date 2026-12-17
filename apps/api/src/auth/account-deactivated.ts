import { ForbiddenException } from '@nestjs/common';

import { type PrismaService } from '../prisma/prisma.service';

/**
 * The error a deactivated account gets when it signs in or asks for a
 * password reset (403, so the shop shows it instead of "wrong password").
 * It says how to reach the shop, from Settings > General.
 */
export async function accountDeactivatedError(prisma: PrismaService): Promise<ForbiddenException> {
  const rows = await prisma.settings
    .findMany({
      where: {
        OR: [
          { group: 'GENERAL', key: { in: ['phone', 'support_email'] } },
          // WhatsApp is set under Settings > Social.
          { group: { in: ['SOCIAL', 'GENERAL'] }, key: 'whatsapp_number' },
        ],
      },
      select: { key: true, value: true },
    })
    .catch(() => [] as Array<{ key: string; value: string }>);
  return new ForbiddenException(deactivatedMessage(rows));
}

export function deactivatedMessage(rows: Array<{ key: string; value: string }>): string {
  const v: Record<string, string> = {};
  for (const r of rows) {
    v[r.key] = (r.value ?? '').trim();
  }
  const ways = [
    v.phone && `call ${v.phone}`,
    v.whatsapp_number && `WhatsApp ${v.whatsapp_number}`,
    v.support_email && `email ${v.support_email}`,
  ].filter(Boolean);
  const how = ways.length ? ` (${ways.join(', ')})` : '';
  return `Your account has been deactivated. Please contact us${how} to reactivate it.`;
}
