/**
 * @jest-environment node
 */

/**
 * Checks that API routes refuse IDs designed to escape the images directory
 */

jest.mock('@/lib/utils/auth', () => ({
  requireApiKey: jest.fn(() => null),
  extractApiKey: jest.fn(() => null),
}));

import { NextRequest } from 'next/server';
import { POST as reprocess, GET as canReprocess } from '@/app/api/images/[categoryId]/[imageId]/reprocess/route';
import { GET as getImage, DELETE as deleteImage } from '@/app/api/images/[categoryId]/[imageId]/route';
import { GET as serveImage } from '@/app/api/img/[...path]/route';
import { GET as getRandom } from '@/app/api/devices/[deviceId]/random/route';
import { GET as getNext } from '@/app/api/devices/[deviceId]/next/route';
import { GET as getCurrent } from '@/app/api/devices/[deviceId]/current/route';

const url = 'http://localhost/api/test';
const badImage = { params: Promise.resolve({ categoryId: '../../config', imageId: '..' }) };

describe('path traversal protection', () => {
  it('rejects unsafe IDs on the reprocess routes', async () => {
    const post = await reprocess(
      new NextRequest(url, { method: 'POST', body: JSON.stringify({}) }),
      badImage
    );
    expect(post.status).toBe(400);
    expect((await canReprocess(new NextRequest(url), badImage)).status).toBe(400);
  });

  it('rejects unsafe device IDs in the reprocess body', async () => {
    const response = await reprocess(
      new NextRequest(url, { method: 'POST', body: JSON.stringify({ deviceIds: ['../../../tmp/evil'] }) }),
      { params: Promise.resolve({ categoryId: 'landscapes', imageId: 'abc123' }) }
    );
    expect(response.status).toBe(400);
  });

  it('rejects unsafe IDs on the image detail and delete routes', async () => {
    expect((await getImage(new NextRequest(url), badImage)).status).toBe(400);
    expect((await deleteImage(new NextRequest(url, { method: 'DELETE' }), badImage)).status).toBe(400);
  });

  it('rejects unsafe paths on the image serving route', async () => {
    for (const path of [
      ['..', '..', 'package.json'],
      ['landscapes', 'abc123', '..', '..', 'secret.txt'],
      ['landscapes', 'abc123', 'nested/file.jpg'],
    ]) {
      const response = await serveImage(new NextRequest(url), { params: Promise.resolve({ path }) });
      expect(response.status).toBe(400);
    }
  });

  it.each([
    ['random', getRandom],
    ['next', getNext],
    ['current', getCurrent],
  ])('rejects unsafe device and category IDs on the %s route', async (_name, handler) => {
    const badDevice = await handler(new NextRequest(url), {
      params: Promise.resolve({ deviceId: '__proto__' }),
    });
    expect(badDevice.status).toBe(400);

    const badCategory = await handler(new NextRequest(`${url}?category=../../etc`), {
      params: Promise.resolve({ deviceId: 'living-room' }),
    });
    expect(badCategory.status).toBe(400);
  });
});
