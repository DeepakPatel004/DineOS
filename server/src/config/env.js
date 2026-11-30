import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });

const booleanFlagSchema = z
  .enum(['true', 'false', '1', '0', ''])
  .optional()
  .transform((val) => val === 'true' || val === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1).optional(),
  TEST_DATABASE_URL: z.string().min(1).optional(),
  DB_SSL: z.enum(['true', 'false', '']).optional(),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters').optional(),
  JWT_EXPIRES_IN: z.string().default('12h'),
  DEMO_MODE: booleanFlagSchema,
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  CLOUDINARY_URL: z.string().optional(),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_FOLDER: z.string().default('dineos/dishes'),
});

export function parseCloudinaryConfig(rawData) {
  const folder = (rawData.CLOUDINARY_FOLDER || 'dineos/dishes').trim() || 'dineos/dishes';
  const rawUrl = rawData.CLOUDINARY_URL?.trim();

  if (rawUrl) {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new Error('Invalid CLOUDINARY_URL format. Expected cloudinary://api_key:api_secret@cloud_name');
    }
    if (parsed.protocol !== 'cloudinary:' || !parsed.username || !parsed.password || !parsed.hostname) {
      throw new Error('Invalid CLOUDINARY_URL format. Expected cloudinary://api_key:api_secret@cloud_name');
    }
    return {
      cloudName: decodeURIComponent(parsed.hostname),
      apiKey: decodeURIComponent(parsed.username),
      apiSecret: decodeURIComponent(parsed.password),
      folder,
    };
  }

  const cloudName = rawData.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = rawData.CLOUDINARY_API_KEY?.trim();
  const apiSecret = rawData.CLOUDINARY_API_SECRET?.trim();
  if (cloudName && apiKey && apiSecret) {
    return { cloudName, apiKey, apiSecret, folder };
  }
  return null;
}

export function loadEnv(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const data = parsed.data;
  const isTest = data.NODE_ENV === 'test';
  const activeDatabaseUrl = isTest
    ? data.TEST_DATABASE_URL || data.DATABASE_URL
    : data.DATABASE_URL;

  if (!isTest && !activeDatabaseUrl) {
    throw new Error('DATABASE_URL is required in development and production environments');
  }

  if (!isTest && !data.JWT_SECRET) {
    throw new Error('JWT_SECRET is required in development and production environments');
  }

  const dbSsl =
    data.DB_SSL === 'true'
      ? true
      : data.DB_SSL === 'false'
        ? false
        : Boolean(activeDatabaseUrl && activeDatabaseUrl.includes('sslmode=require'));

  const cloudinary = parseCloudinaryConfig(data);

  return {
    nodeEnv: data.NODE_ENV,
    isProduction: data.NODE_ENV === 'production',
    isTest,
    port: data.PORT,
    corsOrigin: data.CORS_ORIGIN,
    databaseUrl: activeDatabaseUrl || null,
    dbSsl,
    jwtSecret: data.JWT_SECRET || (isTest ? 'test-only-jwt-secret-not-for-prod' : null),
    jwtExpiresIn: data.JWT_EXPIRES_IN,
    demoMode: data.DEMO_MODE,
    razorpayKeyId: data.RAZORPAY_KEY_ID || null,
    razorpayKeySecret: data.RAZORPAY_KEY_SECRET || null,
    razorpayWebhookSecret: data.RAZORPAY_WEBHOOK_SECRET || null,
    cloudinary,
  };
}
