import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// Integration tokens are encrypted before they reach the database, with a key held outside it (MF_TOKEN_KEY,
// 32 random bytes, base64). AES-256-GCM: 12-byte nonce, 16-byte tag, then the ciphertext. The key version is
// stored beside each row so the key can be rotated. A missing or malformed key stops the connection: tokens
// are never stored in the clear (fail closed).
const KEY_VERSION = Number(process.env.MF_TOKEN_KEY_VERSION ?? '1');

function key(): Buffer {
  const raw = process.env.MF_TOKEN_KEY?.trim();
  const k = raw ? Buffer.from(raw, 'base64') : Buffer.alloc(0);
  if (k.length !== 32) throw new Error('MF_TOKEN_KEY must be set to 32 random bytes, base64-encoded.');
  return k;
}

export function sealTokens(value: unknown): { ciphertext: Buffer; keyVersion: number } {
  if (!Number.isInteger(KEY_VERSION) || KEY_VERSION < 1) throw new Error('MF_TOKEN_KEY_VERSION must be a positive whole number.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { ciphertext: Buffer.concat([iv, cipher.getAuthTag(), body]), keyVersion: KEY_VERSION };
}

// For the sync job, which reads integration_secrets with its own credentials.
export function openTokens<T>(ciphertext: Buffer): T {
  const decipher = createDecipheriv('aes-256-gcm', key(), ciphertext.subarray(0, 12));
  decipher.setAuthTag(ciphertext.subarray(12, 28));
  const body = Buffer.concat([decipher.update(ciphertext.subarray(28)), decipher.final()]);
  return JSON.parse(body.toString('utf8')) as T;
}
