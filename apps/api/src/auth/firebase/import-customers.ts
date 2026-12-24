/* eslint-disable no-console, import/namespace -- a command-line tool; the
   firebase-admin namespace import confuses the import plugin */
/**
 * Copy existing customers to Firebase with their password hashes, so they
 * keep their passwords. Prints numbers and user ids only.
 *
 *   node dist/auth/firebase/import-customers.js            what would happen
 *   node dist/auth/firebase/import-customers.js --apply    do it
 *
 * Customers who never confirmed their email are left out: anyone could have
 * made those accounts. They keep the shop's login until they reset it.
 *
 * Safe to run again: customers already linked are left out. Staff stay on
 * the shop's own login.
 */
import { PrismaClient } from '@prisma/client';
import * as admin from 'firebase-admin';

import { firebasePasswordLink } from './password-account';

const BATCH = 500;

async function main() {
  const apply = process.argv.includes('--apply');
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!projectId || (!emulator && (!clientEmail || !privateKey))) {
    throw new Error('Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY');
  }
  const app = admin.initializeApp(
    emulator
      ? { projectId }
      : { projectId, credential: admin.credential.cert({ projectId, clientEmail, privateKey }) },
  );
  const firebase = app.auth();
  const prisma = new PrismaClient();
  try {
    const customers = await prisma.user.findMany({
      where: {
        role: { in: ['CUSTOMER', 'VENDOR'] },
        firebaseUid: null,
        password: { not: null },
        emailVerified: true,
      },
      select: {
        id: true,
        email: true,
        password: true,
        firstName: true,
        lastName: true,
        status: true,
      },
    });
    console.log(`Project ${projectId}: ${customers.length} customers to copy`);

    // importUsers() doesn't check for duplicate addresses, so look first.
    const taken = new Set<string>();
    for (let i = 0; i < customers.length; i += 100) {
      const { users } = await firebase.getUsers(
        customers.slice(i, i + 100).map((c) => ({ email: c.email.toLowerCase() })),
      );
      users.forEach((u) => u.email && taken.add(u.email.toLowerCase()));
    }
    const ready = customers.filter((c) => !taken.has(c.email.toLowerCase()));
    for (const c of customers.filter((x) => !ready.includes(x))) {
      console.log(`Left out, this email already has a Firebase account: user ${c.id}`);
    }
    if (!apply) {
      console.log(`Dry run: ${ready.length} would be copied. Add --apply to do it.`);
      return;
    }

    let copied = 0;
    for (let i = 0; i < ready.length; i += BATCH) {
      const batch = ready.slice(i, i + BATCH);
      const result = await firebase.importUsers(
        batch.map((c) => ({
          uid: c.id,
          email: c.email.toLowerCase(),
          displayName: `${c.firstName} ${c.lastName}`.trim(),
          emailVerified: true,
          disabled: c.status !== 'ACTIVE',
          passwordHash: Buffer.from(c.password ?? ''),
        })),
        { hash: { algorithm: 'BCRYPT' } },
      );
      const failed = new Map(result.errors.map((e) => [e.index, e.error.code]));
      for (const [index, c] of batch.entries()) {
        const code = failed.get(index);
        if (code) {
          console.log(`Not copied: user ${c.id} (${code})`);
          continue;
        }
        await prisma.$transaction([
          prisma.user.update({ where: { id: c.id }, data: { firebaseUid: c.id } }),
          prisma.account.upsert(firebasePasswordLink(c.id, c.id)),
        ]);
        copied += 1;
      }
    }
    console.log(`Copied ${copied} of ${ready.length}`);
  } finally {
    await prisma.$disconnect();
    await app.delete();
  }
}

main().catch((error: unknown) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
