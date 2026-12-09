import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema, IMAGE_MAX_BYTES, uploadResponseSchema } from '@collab/shared';
import { createTestContext, signUp, type TestUser } from '../../../test/helpers';
import type { ImageStorage } from './image-storage';

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const pngBytes = (extra = 32) => Buffer.from([...PNG_HEADER, ...new Array<number>(extra).fill(0)]);

const stored: Array<{ userId: string; size: number }> = [];
const fakeStorage: ImageStorage = {
  upload: async ({ buffer, userId }) => {
    stored.push({ userId, size: buffer.length });
    return { url: 'https://res.cloudinary.example/collab/image-1.png' };
  },
};

const ctx = createTestContext({ imageStorage: fakeStorage });
const unconfigured = createTestContext();

let ada: TestUser;

beforeEach(async () => {
  stored.length = 0;
  await ctx.reset();
  ada = await signUp(ctx.app);
});
afterAll(async () => {
  await ctx.close();
  await unconfigured.close();
});

const upload = (buffer: Buffer, opts: { cookie?: string; type?: string } = {}) => {
  const req = request(ctx.app).post('/api/uploads/image');
  if (opts.cookie ?? ada.cookie) req.set('Cookie', opts.cookie ?? ada.cookie);
  return req.attach('file', buffer, {
    filename: 'picture.png',
    contentType: opts.type ?? 'image/png',
  });
};

describe('POST /api/uploads/image', () => {
  it('stores a valid image and returns its public URL', async () => {
    const res = await upload(pngBytes());
    expect(res.status).toBe(201);
    expect(uploadResponseSchema.parse(res.body).url).toBe(
      'https://res.cloudinary.example/collab/image-1.png',
    );
    expect(stored).toEqual([{ userId: ada.user.id, size: pngBytes().length }]);
  });

  it('requires a session and stores nothing without one', async () => {
    const res = await request(ctx.app)
      .post('/api/uploads/image')
      .attach('file', pngBytes(), { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(401);
    expect(stored).toHaveLength(0);
  });

  it('rejects a file whose bytes are not an image, whatever its Content-Type says', async () => {
    const script = Buffer.from('<script>alert(1)</script>');
    const res = await upload(script, { type: 'image/png' });
    expect(res.status).toBe(400);
    expect(apiErrorSchema.parse(res.body).code).toBe('BAD_REQUEST');
    expect(stored).toHaveLength(0);
  });

  it('rejects SVG, which can carry scripts', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const res = await upload(svg, { type: 'image/svg+xml' });
    expect(res.status).toBe(400);
    expect(stored).toHaveLength(0);
  });

  it('answers 413 for an image over the size limit', async () => {
    const res = await upload(pngBytes(IMAGE_MAX_BYTES));
    expect(res.status).toBe(413);
    expect(stored).toHaveLength(0);
  });

  it('answers 400 when no file is attached', async () => {
    const res = await request(ctx.app)
      .post('/api/uploads/image')
      .set('Cookie', ada.cookie)
      .field('note', 'no file here');
    expect(res.status).toBe(400);
  });

  it('answers 503 when image storage is not configured', async () => {
    const other = await signUp(unconfigured.app, 'grace@example.com', 'Grace');
    const res = await request(unconfigured.app)
      .post('/api/uploads/image')
      .set('Cookie', other.cookie)
      .attach('file', pngBytes(), { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(503);
    expect(apiErrorSchema.parse(res.body).code).toBe('UNAVAILABLE');
  });
});
