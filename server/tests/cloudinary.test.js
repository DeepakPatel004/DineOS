import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USER_PASSWORD } from '../seed/seed.js';
import { createApp } from '../src/app.js';
import {
  createImageStorageProvider,
  parseImageDataUrl,
  signCloudinaryParams,
} from '../src/common/storage/imageStorage.js';
import { parseCloudinaryConfig } from '../src/config/env.js';
import { createTestPool, getTestDbEnv, prepareTestDatabase } from './helpers/testDb.js';

const ONE_PIXEL_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const ONE_PIXEL_PNG_DATA_URL = `data:image/png;base64,${ONE_PIXEL_PNG_BASE64}`;

describe('Cloudinary Image Storage Unit Tests', () => {
  it('parses CLOUDINARY_URL cleanly and rejects malformed values', () => {
    const parsed = parseCloudinaryConfig({
      CLOUDINARY_URL: 'cloudinary://123456:sec_ret@demo_cloud',
      CLOUDINARY_FOLDER: 'dineos/custom',
    });

    expect(parsed).toEqual({
      cloudName: 'demo_cloud',
      apiKey: '123456',
      apiSecret: 'sec_ret',
      folder: 'dineos/custom',
    });

    expect(() =>
      parseCloudinaryConfig({ CLOUDINARY_URL: 'https://invalid.example.com/123' })
    ).toThrow(/Invalid CLOUDINARY_URL/);
  });

  it('validates allowed image MIME types, blocks SVG XSS, and enforces 2 MB limit', () => {
    const ok = parseImageDataUrl(ONE_PIXEL_PNG_DATA_URL);
    expect(ok.mimeType).toBe('image/png');
    expect(ok.buffer.length).toBeGreaterThan(0);

    const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from('<svg></svg>').toString('base64')}`;
    expect(() => parseImageDataUrl(svgDataUrl)).toThrow(/JPG, PNG, WebP, and GIF/);

    const oversized = `data:image/png;base64,${Buffer.alloc(2 * 1024 * 1024 + 10, 1).toString('base64')}`;
    expect(() => parseImageDataUrl(oversized)).toThrow(/2 MB/);
  });

  it('computes Cloudinary SHA-1 signature accurately and never leaks apiSecret', () => {
    const storage = createImageStorageProvider({
      cloudinary: {
        cloudName: 'dicwiuo8o',
        apiKey: '262439332492894',
        apiSecret: 'unit_test_secret',
        folder: 'dineos/dishes',
      },
    });

    const signed = storage.generateUploadSignature({ fileName: 'Truffle Fries.jpg' });
    expect(signed.cloudName).toBe('dicwiuo8o');
    expect(signed.apiKey).toBe('262439332492894');
    expect(signed.folder).toBe('dineos/dishes');
    expect(signed.publicId).toMatch(/^truffle-fries-[0-9a-f]{8}$/);
    expect(JSON.stringify(signed)).not.toContain('unit_test_secret');

    const expectedSig = crypto
      .createHash('sha1')
      .update(
        `folder=${signed.folder}&public_id=${signed.publicId}&timestamp=${signed.timestamp}unit_test_secret`,
        'utf8'
      )
      .digest('hex');
    expect(signed.signature).toBe(expectedSig);

    const directSig = signCloudinaryParams({ folder: 'a', timestamp: 1700000000 }, 'sec');
    expect(directSig).toHaveLength(40);
  });
});

const baseEnv = getTestDbEnv();
const hasTestDb = Boolean(baseEnv.databaseUrl);

describe.skipIf(!hasTestDb)('Cloudinary Menu Image Endpoints Integration Tests', () => {
  let pool;
  let app;
  let adminToken;
  let chdStaffToken;
  let margheritaId;

  beforeAll(async () => {
    pool = createTestPool();
    await prepareTestDatabase(pool);

    const cloudinaryConfig = {
      cloudName: 'dicwiuo8o',
      apiKey: '262439332492894',
      apiSecret: 'test_cloudinary_secret',
      folder: 'dineos/dishes',
    };

    let uploadSeq = 0;
    const imageStorage = createImageStorageProvider({
      cloudinary: cloudinaryConfig,
      fetchImpl: async (url, init) => {
        expect(url).toBe('https://api.cloudinary.com/v1_1/dicwiuo8o/image/upload');
        expect(init.method).toBe('POST');
        uploadSeq += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            secure_url: `https://res.cloudinary.com/dicwiuo8o/image/upload/v170000000${uploadSeq}/dineos/dishes/dish-${uploadSeq}.png`,
            public_id: `dineos/dishes/dish-${uploadSeq}`,
            width: 800,
            height: 600,
            format: 'png',
            bytes: 68,
          }),
        };
      },
    });

    app = createApp({ env: baseEnv, dbPool: pool, imageStorage });

    const [adminRes, chdStaffRes] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: 'admin@urbanfork.in', password: DEMO_USER_PASSWORD }),
      request(app).post('/api/auth/login').send({ email: 'staff.chd@urbanfork.in', password: DEMO_USER_PASSWORD }),
    ]);

    adminToken = adminRes.body.data.token;
    chdStaffToken = chdStaffRes.body.data.token;

    const { rows: [pizza] } = await pool.query(
      "SELECT id FROM menu_item WHERE name = 'Margherita Pizza'"
    );
    margheritaId = pizza.id;
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('restricts image upload & signature endpoints strictly to BRAND_ADMIN and uploads via Cloudinary', async () => {
    // Outlet Staff blocked with 403
    const [staffSig, staffUpload] = await Promise.all([
      request(app)
        .post('/api/menu/images/signature')
        .set('Authorization', `Bearer ${chdStaffToken}`)
        .send({ fileName: 'pizza.png' }),
      request(app)
        .post('/api/menu/images/upload')
        .set('Authorization', `Bearer ${chdStaffToken}`)
        .send({ imageDataUrl: ONE_PIXEL_PNG_DATA_URL, fileName: 'pizza.png' }),
    ]);
    expect(staffSig.status).toBe(403);
    expect(staffUpload.status).toBe(403);

    // Brand Admin gets signed parameters without leaking secret
    const sigRes = await request(app)
      .post('/api/menu/images/signature')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ fileName: 'margherita.png' });
    expect(sigRes.status).toBe(200);
    expect(sigRes.body.data.cloudName).toBe('dicwiuo8o');
    expect(sigRes.body.data.apiKey).toBe('262439332492894');
    expect(sigRes.body.data.signature).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.stringify(sigRes.body)).not.toContain('test_cloudinary_secret');

    // Brand Admin uploads image data URL -> receives hosted Cloudinary URL
    const uploadRes = await request(app)
      .post('/api/menu/images/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ imageDataUrl: ONE_PIXEL_PNG_DATA_URL, fileName: 'margherita.png' });
    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.data.imageUrl).toMatch(/^https:\/\/res\.cloudinary\.com\/dicwiuo8o\//);

    // Brand Admin can also attach imageDataUrl directly via /items/:itemId/image
    const itemImgRes = await request(app)
      .post(`/api/menu/items/${margheritaId}/image`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ imageDataUrl: ONE_PIXEL_PNG_DATA_URL, fileName: 'pizza-new.png' });
    expect(itemImgRes.status).toBe(200);
    expect(itemImgRes.body.data.imageUrl).toMatch(/^https:\/\/res\.cloudinary\.com\/dicwiuo8o\//);
  });
});
