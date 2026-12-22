/**
 * Path safety helpers
 *
 * Category IDs, image IDs, device IDs and filenames arrive from URLs and
 * request bodies and are used to build file system paths. These helpers make
 * sure such values can never point outside the images directory
 * (a "path traversal" attack, for example an ID of "../../etc").
 */

import path from 'path';
import { IMAGES_DIR } from '@/lib/utils/paths';

// Letters, numbers, dot, underscore and hyphen only. Must start with a letter
// or number, so "." and ".." and hidden files are rejected, as are slashes.
const SAFE_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MAX_SEGMENT_LENGTH = 255;

/**
 * Check that a value is safe to use as a single file or directory name
 */
export function isSafePathSegment(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_SEGMENT_LENGTH &&
    SAFE_SEGMENT_PATTERN.test(value) &&
    !value.includes('..')
  );
}

/**
 * Error thrown when a path would escape the images directory
 */
export class UnsafePathError extends Error {
  constructor() {
    super('Unsafe path segment');
    this.name = 'UnsafePathError';
  }
}

/**
 * Build a path inside the images directory from untrusted segments.
 * Throws UnsafePathError if any segment is unsafe or the result would
 * fall outside the images directory.
 */
export function resolveImagesPath(...segments: string[]): string {
  if (!segments.every(isSafePathSegment)) {
    throw new UnsafePathError();
  }

  const root = path.resolve(IMAGES_DIR);
  const resolved = path.resolve(root, ...segments);

  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new UnsafePathError();
  }

  return resolved;
}
