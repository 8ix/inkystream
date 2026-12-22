import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { getAllImages, getCategoryImages, getImageUrlForDevice } from '@/lib/utils/image';
import { getDevice, touchDeviceLastSeen } from '@/lib/utils/devices';
import { categoryExists } from '@/lib/utils/categories';
import { requireApiKey } from '@/lib/utils/auth';
import { isSafePathSegment } from '@/lib/utils/safe-path';
import { STATE_DIR } from '@/lib/utils/paths';

interface RouteParams {
  params: Promise<{
    deviceId: string;
  }>;
}

// State file for shuffled image queues per device
const SHUFFLE_STATE_FILE = path.join(STATE_DIR, '.device-shuffle-state.json');

interface ShuffleEntry {
  queue: string[];  // Array of image IDs in shuffled order
  position: number; // Current position in the queue
  imageCount: number; // Total images when queue was created (to detect changes)
}

// A Map is used rather than a plain object so that a request-supplied key
// (such as "__proto__") can never touch the object prototype.
type ShuffleState = Map<string, ShuffleEntry>;

/**
 * Fisher-Yates shuffle algorithm for truly random ordering
 */
function shuffleArray<T>(array: T[]): T[] {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

async function getShuffleState(): Promise<ShuffleState> {
  try {
    const content = await fs.readFile(SHUFFLE_STATE_FILE, 'utf-8');
    return new Map(Object.entries(JSON.parse(content) as Record<string, ShuffleEntry>));
  } catch {
    return new Map();
  }
}

async function saveShuffleState(state: ShuffleState): Promise<void> {
  await fs.writeFile(SHUFFLE_STATE_FILE, JSON.stringify(Object.fromEntries(state), null, 2));
}

/**
 * GET /api/devices/[deviceId]/next - Returns the next image in a shuffled sequence
 * 
 * Uses Fisher-Yates shuffle to ensure all images are shown before any repeats.
 * State is persisted to survive server restarts.
 * 
 * Authentication: Requires API key via ?key= parameter or Authorization header
 * 
 * Query params:
 *   - key (required if INKYSTREAM_API_KEY is set): API key for authentication
 *   - category (optional): Category ID to filter by
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  // Check API key authentication
  const authError = requireApiKey(request);
  if (authError) return authError;

  try {
    const { deviceId } = await params;
    const { searchParams } = new URL(request.url);
    const queryCategory = searchParams.get('category');

    // Reject IDs that could be used to escape the images directory
    if (!isSafePathSegment(deviceId) || (queryCategory !== null && queryCategory !== '' && !isSafePathSegment(queryCategory))) {
      return NextResponse.json(
        { success: false, error: 'Invalid device or category ID' },
        { status: 400 }
      );
    }

    // Validate device exists
    const device = await getDevice(deviceId);
    if (!device) {
      return NextResponse.json(
        { success: false, error: `Device '${deviceId}' not found` },
        { status: 404 }
      );
    }

    // Resolve effective category: query param takes precedence, then device filter
    const effectiveCategoryId = queryCategory ?? device.categoryFilter ?? null;

    // Check category if resolved
    if (effectiveCategoryId) {
      const catExists = await categoryExists(effectiveCategoryId);
      if (!catExists) {
        return NextResponse.json(
          { success: false, error: `Category '${effectiveCategoryId}' not found` },
          { status: 400 }
        );
      }
    }

    // Get images
    const images = effectiveCategoryId
      ? await getCategoryImages(effectiveCategoryId)
      : await getAllImages();

    // Filter to images that have a variant for this device
    const validImages = images.filter((img) =>
      img.variants.some((v) => v.deviceId === deviceId)
    );

    if (validImages.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'No images found for the specified criteria',
        },
        { status: 404 }
      );
    }

    // Get current image IDs for comparison
    const currentImageIds = validImages.map(img => img.id);
    
    // Load shuffle state
    const state = await getShuffleState();
    const stateKey = effectiveCategoryId ? `${deviceId}:${effectiveCategoryId}` : deviceId;
    const savedState = state.get(stateKey);

    // Check if we need to create or refresh the shuffle queue
    let deviceState: ShuffleEntry;
    if (
      !savedState ||
      savedState.position >= savedState.queue.length ||
      savedState.imageCount !== currentImageIds.length ||
      // Check if images have changed (new images added or removed)
      !savedState.queue.every(id => currentImageIds.includes(id))
    ) {
      // Create a new shuffled queue
      deviceState = {
        queue: shuffleArray(currentImageIds),
        position: 0,
        imageCount: currentImageIds.length,
      };
    } else {
      deviceState = savedState;
    }

    // Get the next image ID from the shuffled queue
    const nextImageId = deviceState.queue[deviceState.position];
    const nextImage = validImages.find(img => img.id === nextImageId);

    if (!nextImage) {
      // This shouldn't happen, but handle gracefully by reshuffling
      const shuffledIds = shuffleArray(currentImageIds);
      deviceState = {
        queue: shuffledIds,
        position: 0,
        imageCount: currentImageIds.length,
      };
      const fallbackImage = validImages.find(img => img.id === shuffledIds[0])!;
      
      state.set(stateKey, { ...deviceState, position: 1 });
      await saveShuffleState(state);
      await touchDeviceLastSeen(deviceId);

      return NextResponse.json({
        success: true,
        data: {
          imageUrl: getImageUrlForDevice(fallbackImage.categoryId, fallbackImage.id, deviceId, request),
          imageId: fallbackImage.id,
          categoryId: fallbackImage.categoryId,
          deviceId,
          deviceName: device.name,
          position: 1,
          totalImages: validImages.length,
        },
      });
    }

    // Increment position for next call
    state.set(stateKey, {
      ...deviceState,
      position: deviceState.position + 1,
    });
    await saveShuffleState(state);

    // Record last seen
    await touchDeviceLastSeen(deviceId);

    return NextResponse.json({
      success: true,
      data: {
        imageUrl: getImageUrlForDevice(nextImage.categoryId, nextImage.id, deviceId, request),
        imageId: nextImage.id,
        categoryId: nextImage.categoryId,
        deviceId,
        deviceName: device.name,
        position: deviceState.position + 1,
        totalImages: validImages.length,
      },
    });
  } catch (error) {
    console.error('Error getting next image:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to get next image' },
      { status: 500 }
    );
  }
}
