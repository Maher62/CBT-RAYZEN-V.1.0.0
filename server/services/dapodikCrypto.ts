import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface EncryptedTokenPayload {
  encrypted: string;
  iv: string;
  authTag: string;
  last4: string;
}

function getMasterKeyFilePath(): string {
  const dbPath = process.env.DATABASE_PATH
    ? path.resolve(process.env.DATABASE_PATH)
    : path.resolve(process.cwd(), 'data', 'tka_smk_pro.db');
  return path.join(path.dirname(dbPath), '.dapodik_master.key');
}

function getEncryptionKey(): Buffer {
  const envSecret = process.env.DAPODIK_SECRET_KEY?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }

  const keyFilePath = getMasterKeyFilePath();
  const keyDir = path.dirname(keyFilePath);
  if (!fs.existsSync(keyDir)) {
    fs.mkdirSync(keyDir, { recursive: true });
  }

  if (fs.existsSync(keyFilePath)) {
    const existingHex = fs.readFileSync(keyFilePath, 'utf-8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(existingHex)) {
      return Buffer.from(existingHex, 'hex');
    }
  }

  const generated = crypto.randomBytes(32);
  fs.writeFileSync(keyFilePath, generated.toString('hex'), { encoding: 'utf-8', mode: 0o600 });
  return generated;
}

export function encryptDapodikToken(plainToken: string): EncryptedTokenPayload {
  const cleanToken = plainToken.trim();
  if (!cleanToken) {
    throw new Error('Token Web Service Dapodik tidak boleh kosong.');
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encryptedBuf = Buffer.concat([cipher.update(cleanToken, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const last4 = cleanToken.length >= 4 ? cleanToken.slice(-4) : cleanToken;

  return {
    encrypted: encryptedBuf.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    last4
  };
}

export function decryptDapodikToken(payload: {
  token_encrypted: string | null;
  token_iv: string | null;
  token_auth_tag: string | null;
}): string {
  if (!payload.token_encrypted || !payload.token_iv || !payload.token_auth_tag) {
    throw new Error('Token Web Service Dapodik belum dikonfigurasi.');
  }

  const key = getEncryptionKey();
  const iv = Buffer.from(payload.token_iv, 'base64');
  const authTag = Buffer.from(payload.token_auth_tag, 'base64');
  const encryptedBuf = Buffer.from(payload.token_encrypted, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decryptedBuf = Buffer.concat([decipher.update(encryptedBuf), decipher.final()]);
  return decryptedBuf.toString('utf8');
}

export function sanitizeSecretFromText(message: string, secret?: string | null): string {
  let output = String(message || '');
  output = output.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  if (secret && secret.trim().length >= 4) {
    output = output.split(secret.trim()).join('[REDACTED]');
  }
  return output;
}
