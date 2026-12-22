import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/**
 * Encrypts secrets kept in the database (AES-256-GCM). The key comes from
 * CREDENTIALS_ENCRYPTION_KEY (32 bytes, base64); losing or changing it means
 * the saved secrets must be entered again.
 */
const VERSION = 'v1';

export function parseEncryptionKey(raw: string | undefined): Buffer | null {
  if (!raw) {
    return null;
  }
  const key = Buffer.from(raw.trim(), 'base64');
  return key.length === 32 ? key : null;
}

/** `context` ties the ciphertext to its record, so it can't be moved to another. */
export function encryptSecret(plain: string, key: Buffer, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), body]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64')))
    .join('.');
}

/** Throws when the key is wrong or the value was altered. */
export function decryptSecret(sealed: string, key: Buffer, context: string): string {
  const [version, iv, tag, body] = sealed.split('.');
  if (version !== VERSION || !iv || !tag || body === undefined) {
    throw new Error('Unknown secret format');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString(
    'utf8',
  );
}
