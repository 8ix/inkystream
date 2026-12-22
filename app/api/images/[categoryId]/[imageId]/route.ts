import { NextRequest, NextResponse } from 'next/server';
import { deleteImage, getImage } from '@/lib/utils/image';
import { isSafePathSegment } from '@/lib/utils/safe-path';

interface RouteParams {
  params: Promise<{
    categoryId: string;
    imageId: string;
  }>;
}

/**
 * GET /api/images/[categoryId]/[imageId] - Get image details
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { categoryId, imageId } = await params;

    if (!isSafePathSegment(categoryId) || !isSafePathSegment(imageId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid category or image ID' },
        { status: 400 }
      );
    }

    const image = await getImage(categoryId, imageId);

    if (!image) {
      return NextResponse.json(
        { success: false, error: 'Image not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: image,
    });
  } catch (error) {
    console.error('Error getting image:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to get image' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/images/[categoryId]/[imageId] - Delete an image
 * 
 * Note: We don't check if the category exists - this allows deleting
 * orphaned images even if their category definition was removed.
 */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { categoryId, imageId } = await params;

    if (!isSafePathSegment(categoryId) || !isSafePathSegment(imageId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid category or image ID' },
        { status: 400 }
      );
    }

    // Check image exists
    const image = await getImage(categoryId, imageId);
    if (!image) {
      return NextResponse.json(
        { success: false, error: 'Image not found' },
        { status: 404 }
      );
    }

    // Delete the image
    const deleted = await deleteImage(categoryId, imageId);

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: 'Failed to delete image' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: { deleted: true, imageId, categoryId },
    });
  } catch (error) {
    console.error('Error deleting image:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete image' },
      { status: 500 }
    );
  }
}
