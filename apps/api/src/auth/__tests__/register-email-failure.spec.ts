import { ServiceUnavailableException } from '@nestjs/common';

import { AuthService } from '../auth.service';

/**
 * Registration returned 500 when the verification email failed, although the
 * account had been created; retrying then said "email already exists".
 */
describe('AuthService.register when the verification email fails', () => {
  function build(sendEmail: jest.Mock) {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'new@example.com',
          firstName: 'New',
          lastName: 'Customer',
          role: 'CUSTOMER',
          emailVerified: false,
          createdAt: new Date(),
        }),
        update: jest.fn().mockResolvedValue({}),
        findFirst: jest.fn(),
      },
    };
    const config = { get: jest.fn((_key: string, fallback?: unknown) => fallback ?? 'x') };
    const jwt = { signAsync: jest.fn().mockResolvedValue('token') };
    const service = new AuthService(prisma as any, jwt as any, config as any, { sendEmail } as any);
    jest
      .spyOn(service, 'generateTokens')
      .mockResolvedValue({ accessToken: 'a', refreshToken: 'r' } as any);
    return { service, prisma };
  }

  const dto = {
    email: 'new@example.com',
    password: 'QaAudit123A',
    firstName: 'New',
    lastName: 'Customer',
    acceptTerms: true,
  } as any;

  it('still signs the new customer in and says the email was not sent', async () => {
    const { service } = build(jest.fn().mockRejectedValue(new Error('SMTP down')));
    const result = await service.register(dto);
    expect(result.user.email).toBe('new@example.com');
    expect(result.verificationEmailSent).toBe(false);
  });

  it('reports a sent email when SMTP works', async () => {
    const { service } = build(jest.fn().mockResolvedValue(undefined));
    expect((await service.register(dto)).verificationEmailSent).toBe(true);
  });

  it('tells a customer asking to resend that sending failed (503, not 500)', async () => {
    const { service, prisma } = build(jest.fn().mockRejectedValue(new Error('SMTP down')));
    prisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      email: 'new@example.com',
      firstName: 'New',
      lastName: 'Customer',
      emailVerified: false,
    });
    await expect(service.resendVerification({ email: 'new@example.com' } as any)).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
