import { HealthController } from '../health.controller';

/** Public /health exposed environment, uptime and memory, and never really checked anything (ENV-04). */
describe('HealthController.healthCheck', () => {
  function build(dbOk: boolean, redisOk: boolean) {
    const prisma = {
      $queryRaw: jest.fn(() => (dbOk ? Promise.resolve([1]) : Promise.reject(new Error('db')))),
    };
    const queue = {
      client: {
        ping: jest.fn(() => (redisOk ? Promise.resolve('PONG') : Promise.reject(new Error('r')))),
      },
    };
    return new HealthController(prisma as any, queue as any);
  }

  it('reports only up/down per dependency', async () => {
    const result = await build(true, true).healthCheck();
    expect(result.status).toBe('ok');
    expect(result.checks).toEqual({ database: 'up', redis: 'up', memory: expect.any(String) });
    expect(result).not.toHaveProperty('environment');
    expect(result).not.toHaveProperty('uptime');
    expect(result).not.toHaveProperty('version');
  });

  it('reports an unreachable database or Redis as down', async () => {
    const result = await build(false, false).healthCheck();
    expect(result.status).toBe('error');
    expect(result.checks.database).toBe('down');
    expect(result.checks.redis).toBe('down');
  });
});
