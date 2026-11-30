import { badRequest } from '../errors/AppError.js';
/**
 * Dish image storage abstraction.
 *
 * By default (`url_only`), DineOS validates and stores external HTTPS/HTTP image URLs
 * (such as Unsplash, Pexels, or a CDN) in `menu_item.image_url` so updates propagate
 * centrally across all outlets without storing large binaries in PostgreSQL.
 *
 * When an external object storage provider (e.g., S3, R2, or Cloudinary) is configured
 * in the future, implement `uploadBuffer({ fileBuffer, mimeType, fileName })` here.
 */
export function createImageStorageProvider({ mode = 'url_only' } = {}) {
  return {
    mode,

    validateImageUrl(rawUrl) {
      if (rawUrl === null || rawUrl === '') {
        return null;
      }

      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch {
        throw badRequest('INVALID_IMAGE_URL', 'Dish image must be a valid http(s) URL.');
      }

      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw badRequest(
          'INVALID_IMAGE_URL',
          'Only http:// and https:// dish image URLs are allowed.'
        );
      }

      return parsed.toString();
    },

    async resolveDishImageInput({ imageUrl, hasBinaryUpload = false }) {
      if (hasBinaryUpload) {
        throw badRequest(
          'UPLOAD_STORAGE_NOT_CONFIGURED',
          'Direct binary image upload is not configured on this server. Provide an https:// imageUrl or configure an external object storage adapter.'
        );
      }
      return this.validateImageUrl(imageUrl ?? null);
    },
  };
}
