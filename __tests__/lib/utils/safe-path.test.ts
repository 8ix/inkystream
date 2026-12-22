/**
 * @jest-environment node
 */

import path from 'path';
import { isSafePathSegment, resolveImagesPath, UnsafePathError } from '@/lib/utils/safe-path';
import { IMAGES_DIR } from '@/lib/utils/paths';

describe('isSafePathSegment', () => {
  it.each([
    'landscapes',
    'living-room-frame',
    'living-room-frame.jpg',
    'thumbnail.png',
    '3f2b8c1e-9a4d-4e21-b0a7-5d6c7e8f9a0b',
    'my_category_1',
  ])('accepts %s', (value) => {
    expect(isSafePathSegment(value)).toBe(true);
  });

  it.each([
    '',
    '.',
    '..',
    '../etc',
    '..\\windows',
    'a/b',
    'a\\b',
    '/etc/passwd',
    '.hidden',
    'a..b',
    '__proto__',
    'name with spaces',
    'null\0byte',
    '%2e%2e',
    'a'.repeat(256),
  ])('rejects %j', (value) => {
    expect(isSafePathSegment(value)).toBe(false);
  });

  it('rejects values that are not strings', () => {
    expect(isSafePathSegment(undefined)).toBe(false);
    expect(isSafePathSegment(null)).toBe(false);
    expect(isSafePathSegment(42)).toBe(false);
    expect(isSafePathSegment(['a'])).toBe(false);
  });
});

describe('resolveImagesPath', () => {
  it('builds a path inside the images directory', () => {
    expect(resolveImagesPath('landscapes', 'abc123', 'thumbnail.png')).toBe(
      path.resolve(IMAGES_DIR, 'landscapes', 'abc123', 'thumbnail.png')
    );
  });

  it('throws when any segment tries to leave the images directory', () => {
    expect(() => resolveImagesPath('..', 'config')).toThrow(UnsafePathError);
    expect(() => resolveImagesPath('landscapes', '../../config')).toThrow(UnsafePathError);
    expect(() => resolveImagesPath('landscapes', 'abc123', '/etc/passwd')).toThrow(UnsafePathError);
  });
});
