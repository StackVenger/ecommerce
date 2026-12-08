import { totalmem } from 'os';

import { InjectQueue } from '@nestjs/bull';
import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { Queue } from 'bull';

import { PrismaService } from '../prisma/prisma.service';

/** A dependency that does not answer within this time counts as down. */
const CHECK_TIMEOUT_MS = 2000;

function withTimeout<T>(work: Promise<T>): Promise<T> {
  return Promise.race([
    work,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error('timed out')), CHECK_TIMEOUT_MS),
    ),
  ]);
}

/**
 * Public health response. Only up/down per dependency: uptime, environment,
 * version, memory figures and error text help an attacker, not a monitor.
 */
interface HealthCheckResult {
  status: 'ok' | 'error';
  timestamp: string;
  checks: {
    database: 'up' | 'down';
    redis: 'up' | 'down';
    memory: 'up' | 'down';
  };
}

interface HealthStatus {
  status: 'up' | 'down';
  responseTime?: number;
  error?: string;
}

interface MemoryStatus {
  status: 'up' | 'down';
  used: number;
  total: number;
  percentage: number;
}

@ApiTags('Health')
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    // Any Bull queue shares the app's Redis connection settings.
    @InjectQueue('email') private readonly queue: Queue,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Comprehensive health check' })
  @ApiResponse({ status: 200, description: 'Service is healthy' })
  @ApiResponse({ status: 503, description: 'Service is unhealthy' })
  async healthCheck(): Promise<HealthCheckResult> {
    const checks = {
      database: await this.checkDatabase(),
      redis: await this.checkRedis(),
      memory: this.checkMemory(),
    };

    const allHealthy = Object.values(checks).every((check) => check.status === 'up');

    return {
      status: allHealthy ? 'ok' : 'error',
      timestamp: new Date().toISOString(),
      checks: {
        database: checks.database.status,
        redis: checks.redis.status,
        memory: checks.memory.status,
      },
    };
  }

  @Get('healthz')
  @ApiOperation({ summary: 'Simple liveness probe' })
  @ApiResponse({ status: 200, description: 'Service is alive' })
  async livenessCheck(): Promise<{ status: string; timestamp: string }> {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  private async checkDatabase(): Promise<HealthStatus> {
    try {
      const start = Date.now();
      await withTimeout(this.prisma.$queryRaw`SELECT 1`);
      const responseTime = Date.now() - start;
      return { status: 'up', responseTime };
    } catch (error) {
      return {
        status: 'down',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private async checkRedis(): Promise<HealthStatus> {
    try {
      const start = Date.now();
      await withTimeout(this.queue.client.ping());
      const responseTime = Date.now() - start;
      return { status: 'up', responseTime };
    } catch (error) {
      return {
        status: 'down',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private checkMemory(): MemoryStatus {
    const memUsage = process.memoryUsage();
    const totalMemory = totalmem();
    const usedMemory = memUsage.heapUsed;
    const percentage = (usedMemory / totalMemory) * 100;

    return {
      status: percentage < 90 ? 'up' : 'down',
      used: Math.round(usedMemory / 1024 / 1024),
      total: Math.round(totalMemory / 1024 / 1024),
      percentage: Math.round(percentage * 100) / 100,
    };
  }
}
