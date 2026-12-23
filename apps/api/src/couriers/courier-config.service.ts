import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CourierConfiguration, CourierName, Prisma } from '@prisma/client';

import { CourierApiError, CourierCredentials, CustomerHistoryProvider } from './courier-types';
import {
  COURIER_URL_FIELDS,
  CourierUrls,
  DEFAULT_COURIER_URLS,
  cleanBaseUrl,
  courierUrls,
  newHosts,
} from './courier-urls';
import { UpdateCourierDto } from './dto/update-courier.dto';
import { PathaoCustomerHistoryService } from './pathao-customer-history.service';
import { SteadfastCustomerHistoryService } from './steadfast-customer-history.service';
import { decryptSecret, encryptSecret, parseEncryptionKey } from '../common/crypto/secret-box';
import { PrismaService } from '../prisma/prisma.service';

type KeyField = 'clientId' | 'clientSecret' | 'apiKey' | 'secretKey';

export const COURIER_FIELDS: Record<CourierName, [KeyField, KeyField]> = {
  PATHAO: ['clientId', 'clientSecret'],
  STEADFAST: ['apiKey', 'secretKey'],
};

export const COURIERS: CourierName[] = ['PATHAO', 'STEADFAST'];
export const DEFAULT_CACHE_HOURS = 24;

/** Shown instead of a saved key: only the last characters of the public half. */
export function maskKey(value: string): string {
  return value.length >= 12 ? `••••••••${value.slice(-4)}` : '••••••••';
}

@Injectable()
export class CourierConfigService {
  private readonly logger = new Logger(CourierConfigService.name);
  private readonly providers: Record<CourierName, CustomerHistoryProvider>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    pathao: PathaoCustomerHistoryService,
    steadfast: SteadfastCustomerHistoryService,
  ) {
    this.providers = { PATHAO: pathao, STEADFAST: steadfast };
  }

  provider(courier: CourierName): CustomerHistoryProvider {
    return this.providers[courier];
  }

  getAllRows(): Promise<CourierConfiguration[]> {
    return this.prisma.courierConfiguration.findMany();
  }

  /** What the admin page shows. Never contains a usable key. */
  async list() {
    const rows = await this.getAllRows();
    return Promise.all(
      COURIERS.map((c) =>
        this.view(
          c,
          rows.find((r) => r.courier === c),
        ),
      ),
    );
  }

  async update(courier: CourierName, dto: UpdateCourierDto) {
    const fields = COURIER_FIELDS[courier];
    const row = await this.prisma.courierConfiguration.findUnique({ where: { courier } });
    const typed = fields
      .map((f) => [f, dto[f]?.trim()] as const)
      .filter((entry): entry is readonly [KeyField, string] => !!entry[1]);

    const data: Prisma.CourierConfigurationUpdateInput = {};
    const urls = courierUrls(courier, row);
    const nextUrls: CourierUrls = { ...urls };
    for (const field of COURIER_URL_FIELDS[courier]) {
      const value = dto[field];
      if (value !== undefined) {
        const standard = DEFAULT_COURIER_URLS[courier][field];
        nextUrls[field] = value.trim() ? cleanBaseUrl(value) : standard;
        // Not stored when it is the built-in one, so later updates still apply.
        data[field] = nextUrls[field] === standard ? null : nextUrls[field];
      }
    }
    const urlsChanged = COURIER_URL_FIELDS[courier].some((f) => nextUrls[f] !== urls[f]);
    // The keys go to this address: only someone who knows them may send them to
    // a new site, or an admin could read the hidden keys that way.
    const [newHost] = newHosts(courier, urls, nextUrls);
    if (newHost && row?.credentials && typed.length < fields.length) {
      throw new BadRequestException(
        `Your keys would be sent to a new address (${newHost}). Enter both keys again to confirm.`,
      );
    }
    if (urlsChanged) {
      data.connectionStatus = 'NOT_TESTED';
      data.connectionMessage = null;
      data.cooldownUntil = null;
    }
    if (typed.length > 0) {
      const merged = { ...(row ? this.tryDecrypt(row) : null), ...Object.fromEntries(typed) };
      if (fields.some((f) => !merged[f])) {
        throw new BadRequestException('Enter both keys for this courier.');
      }
      data.credentials = encryptSecret(JSON.stringify(merged), this.key(), courier);
      data.connectionStatus = 'NOT_TESTED';
      data.connectionMessage = null;
      data.cooldownUntil = null;
    }
    if (dto.isEnabled && !data.credentials && !row?.credentials) {
      throw new BadRequestException('Save the API keys before turning this courier on.');
    }
    if (dto.isEnabled !== undefined) {
      data.isEnabled = dto.isEnabled;
    }
    if (dto.cacheHours !== undefined) {
      data.cacheHours = dto.cacheHours;
    }
    await this.prisma.courierConfiguration.upsert({
      where: { courier },
      update: data,
      create: { ...(data as Prisma.CourierConfigurationCreateInput), courier },
    });
    if (urlsChanged) {
      const list = COURIER_URL_FIELDS[courier].map((f) => nextUrls[f]).join(', ');
      this.logger.log(`${courier} API address changed to ${list}`);
    }
    // New keys and addresses are checked at once, so a typo shows up here and not on an order.
    if (typed.length > 0 || (urlsChanged && row?.credentials)) {
      return this.test(courier);
    }
    return this.viewOf(courier);
  }

  async test(courier: CourierName) {
    const row = await this.prisma.courierConfiguration.findUnique({ where: { courier } });
    if (!row?.credentials) {
      throw new BadRequestException('Save the API keys first.');
    }
    let connectionStatus: 'CONNECTED' | 'FAILED' = 'CONNECTED';
    let connectionMessage: string | null = null;
    try {
      await this.provider(courier).testConnection(this.credentials(row), courierUrls(courier, row));
    } catch (err) {
      connectionStatus = 'FAILED';
      connectionMessage = this.message(err);
      const unreadable =
        err instanceof CourierApiError && ['UNAVAILABLE', 'BAD_RESPONSE'].includes(err.code);
      if (unreadable && row.baseUrl) {
        connectionMessage += ' Check the API base URL.';
      }
    }
    await this.prisma.courierConfiguration.update({
      where: { courier },
      data: { connectionStatus, connectionMessage, lastTestedAt: new Date() },
    });
    return this.viewOf(courier);
  }

  /** Throws a CourierApiError when the saved keys can't be read. */
  credentials(row: CourierConfiguration): CourierCredentials {
    const found = this.tryDecrypt(row);
    if (!found) {
      throw new CourierApiError(
        'AUTH',
        'The saved API keys can no longer be read. Enter them again in Settings > Couriers.',
      );
    }
    return found;
  }

  /** Wrong keys: stop calling until an admin fixes them (repeated 401s lock the account). */
  async markRejected(courier: CourierName, message: string): Promise<void> {
    await this.prisma.courierConfiguration.update({
      where: { courier },
      data: { connectionStatus: 'FAILED', connectionMessage: message },
    });
  }

  async markLimited(courier: CourierName, until: Date): Promise<void> {
    await this.prisma.courierConfiguration.update({
      where: { courier },
      data: { cooldownUntil: until },
    });
  }

  private message(err: unknown): string {
    if (err instanceof CourierApiError) {
      return err.message;
    }
    this.logger.error(`Courier connection test failed: ${(err as Error).name}`);
    return 'The connection test failed.';
  }

  private async viewOf(courier: CourierName) {
    const row = await this.prisma.courierConfiguration.findUnique({ where: { courier } });
    return this.view(courier, row);
  }

  private async view(courier: CourierName, row: CourierConfiguration | null | undefined) {
    const [publicField, secretField] = COURIER_FIELDS[courier];
    const saved = row?.credentials ? this.tryDecrypt(row) : null;
    const urls = courierUrls(courier, row);
    const lastLookup = await this.prisma.courierLookupLog.findFirst({
      where: { courier },
      orderBy: { createdAt: 'desc' },
      select: { requestStatus: true, errorMessage: true, createdAt: true },
    });
    return {
      courier,
      isEnabled: row?.isEnabled ?? false,
      hasCredentials: !!row?.credentials,
      maskedKeys: saved
        ? { [publicField]: maskKey(saved[publicField] ?? ''), [secretField]: '••••••••' }
        : {},
      connectionStatus: row?.connectionStatus ?? ('NOT_TESTED' as const),
      connectionMessage: row?.connectionMessage ?? null,
      lastTestedAt: row?.lastTestedAt ?? null,
      baseUrls: COURIER_URL_FIELDS[courier].map((field) => ({
        field,
        value: urls[field],
        standard: DEFAULT_COURIER_URLS[courier][field],
      })),
      cacheHours: row?.cacheHours ?? DEFAULT_CACHE_HOURS,
      cooldownUntil:
        row?.cooldownUntil && row.cooldownUntil.getTime() > Date.now() ? row.cooldownUntil : null,
      lastLookup,
    };
  }

  private tryDecrypt(row: CourierConfiguration): CourierCredentials | null {
    const key = parseEncryptionKey(this.config.get<string>('CREDENTIALS_ENCRYPTION_KEY'));
    if (!row.credentials || !key) {
      return null;
    }
    try {
      return JSON.parse(decryptSecret(row.credentials, key, row.courier)) as CourierCredentials;
    } catch {
      this.logger.error(`Saved ${row.courier} keys could not be decrypted`);
      return null;
    }
  }

  private key(): Buffer {
    const key = parseEncryptionKey(this.config.get<string>('CREDENTIALS_ENCRYPTION_KEY'));
    if (!key) {
      throw new ServiceUnavailableException(
        'API keys cannot be saved yet: CREDENTIALS_ENCRYPTION_KEY is not set on the server.',
      );
    }
    return key;
  }
}
