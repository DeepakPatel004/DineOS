import crypto from 'node:crypto';
import { AppError, badRequest } from '../errors/AppError.js';

export const MAX_DISH_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

const ALLOWED_IMAGE_MIME_TYPES = new Map([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
]);

function sanitizePublicId(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;
  const stem = rawName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  if (!stem) return null;
  return `${stem}-${crypto.randomBytes(4).toString('hex')}`;
}

export function signCloudinaryParams(params, apiSecret) {
  const entries = Object.entries(params)
    .filter(([, val]) => val !== undefined && val !== null && val !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  const serialized = entries.map(([k, v]) => `${k}=${v}`).join('&');
  return crypto
    .createHash('sha1')
    .update(`${serialized}${apiSecret}`, 'utf8')
    .digest('hex');
}

export function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') {
    throw badRequest('INVALID_IMAGE_DATA', 'Image payload must be a valid base64 data URI.');
  }

  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) {
    throw badRequest(
      'INVALID_IMAGE_DATA',
      'Image payload must be a valid base64 data:image/... URI.'
    );
  }

  const rawMime = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_MIME_TYPES.get(rawMime);
  if (!ext) {
    throw badRequest(
      'INVALID_IMAGE_TYPE',
      'Only JPG, PNG, WebP, and GIF dish images are allowed.'
    );
  }

  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const cleanBase64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(cleanBase64, 'base64');

  if (buffer.length === 0) {
    throw badRequest('INVALID_IMAGE_DATA', 'Uploaded image payload is empty.');
  }
  if (buffer.length > MAX_DISH_IMAGE_BYTES) {
    throw badRequest('IMAGE_TOO_LARGE', 'Dish image must not exceed 2 MB.');
  }

  return { buffer, mimeType: normalizedMime, ext };
}

/**
 * Dish image storage abstraction.
 *
 * Supports:
 * - `url_only`: validates external http(s) URLs in `menu_item.image_url`.
 * - `cloudinary`: uploads validated images (data URI or Buffer) to Cloudinary
 *   and issues short-lived signed upload parameters for direct browser uploads.
 */
export function createImageStorageProvider({
  mode,
  cloudinary = null,
  fetchImpl = fetch,
} = {}) {
  const isCloudinaryConfigured = Boolean(
    cloudinary?.cloudName && cloudinary?.apiKey && cloudinary?.apiSecret
  );
  const resolvedMode = mode || (isCloudinaryConfigured ? 'cloudinary' : 'url_only');

  return {
    mode: resolvedMode,

    isCloudinaryConfigured() {
      return isCloudinaryConfigured;
    },

    validateImageUrl(rawUrl) {
      if (rawUrl === null || rawUrl === '') {
        return null;
      }

      if (typeof rawUrl === 'string' && rawUrl.length > 1000) {
        throw badRequest('INVALID_IMAGE_URL', 'Dish image URL must be 1000 characters or fewer.');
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

    generateUploadSignature({ fileName = null, folder = null } = {}) {
      if (!isCloudinaryConfigured) {
        throw badRequest(
          'UPLOAD_STORAGE_NOT_CONFIGURED',
          'Cloudinary upload storage is not configured on this server.'
        );
      }

      const targetFolder = (folder || cloudinary.folder || 'dineos/dishes').trim();
      const timestamp = Math.floor(Date.now() / 1000);
      const publicId = sanitizePublicId(fileName);

      const signable = {
        folder: targetFolder,
        ...(publicId ? { public_id: publicId } : {}),
        timestamp,
      };

      const signature = signCloudinaryParams(signable, cloudinary.apiSecret);

      return {
        provider: 'CLOUDINARY',
        cloudName: cloudinary.cloudName,
        apiKey: cloudinary.apiKey,
        folder: targetFolder,
        timestamp,
        signature,
        ...(publicId ? { publicId } : {}),
        uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudinary.cloudName)}/image/upload`,
        maxBytes: MAX_DISH_IMAGE_BYTES,
      };
    },

    async uploadBuffer({ buffer, mimeType, fileName = 'dish-photo' }) {
      if (!isCloudinaryConfigured) {
        throw badRequest(
          'UPLOAD_STORAGE_NOT_CONFIGURED',
          'Cloudinary upload storage is not configured on this server.'
        );
      }

      const normalizedMime = (mimeType || '').toLowerCase() === 'image/jpg'
        ? 'image/jpeg'
        : (mimeType || '').toLowerCase();
      const ext = ALLOWED_IMAGE_MIME_TYPES.get(normalizedMime);
      if (!ext) {
        throw badRequest(
          'INVALID_IMAGE_TYPE',
          'Only JPG, PNG, WebP, and GIF dish images are allowed.'
        );
      }
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw badRequest('INVALID_IMAGE_DATA', 'Uploaded image buffer is empty.');
      }
      if (buffer.length > MAX_DISH_IMAGE_BYTES) {
        throw badRequest('IMAGE_TOO_LARGE', 'Dish image must not exceed 2 MB.');
      }

      const signed = this.generateUploadSignature({ fileName });
      const form = new FormData();
      const safeFileName = `${signed.publicId || 'dish'}.${ext}`;
      form.append('file', new Blob([buffer], { type: normalizedMime }), safeFileName);
      form.append('api_key', signed.apiKey);
      form.append('timestamp', String(signed.timestamp));
      form.append('signature', signed.signature);
      form.append('folder', signed.folder);
      if (signed.publicId) {
        form.append('public_id', signed.publicId);
      }

      let response;
      try {
        response = await fetchImpl(signed.uploadUrl, {
          method: 'POST',
          body: form,
        });
      } catch {
        throw new AppError(
          502,
          'IMAGE_UPLOAD_UNAVAILABLE',
          'Unable to reach Cloudinary upload service.'
        );
      }

      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.secure_url) {
        const reason = payload?.error?.message || 'Cloudinary image upload failed.';
        throw new AppError(502, 'IMAGE_UPLOAD_FAILED', reason);
      }

      return {
        imageUrl: payload.secure_url,
        publicId: payload.public_id,
        width: payload.width ?? null,
        height: payload.height ?? null,
        format: payload.format ?? ext,
        bytes: payload.bytes ?? buffer.length,
      };
    },

    async uploadDataUrl({ dataUrl, fileName = 'dish-photo' }) {
      const { buffer, mimeType } = parseImageDataUrl(dataUrl);
      return this.uploadBuffer({ buffer, mimeType, fileName });
    },

    async resolveDishImageInput({ imageUrl, imageDataUrl = null, hasBinaryUpload = false, fileName }) {
      const rawDataUri =
        imageDataUrl ||
        (typeof imageUrl === 'string' && imageUrl.trim().startsWith('data:') ? imageUrl.trim() : null);

      if (rawDataUri) {
        if (!isCloudinaryConfigured) {
          throw badRequest(
            'UPLOAD_STORAGE_NOT_CONFIGURED',
            'Direct image upload storage is not configured on this server. Provide an https:// imageUrl or configure Cloudinary.'
          );
        }
        const uploaded = await this.uploadDataUrl({ dataUrl: rawDataUri, fileName });
        return uploaded.imageUrl;
      }

      if (hasBinaryUpload) {
        throw badRequest(
          'UPLOAD_STORAGE_NOT_CONFIGURED',
          'Direct binary image upload is not configured on this server. Provide an https:// imageUrl or configure Cloudinary.'
        );
      }

      return this.validateImageUrl(imageUrl ?? null);
    },
  };
}
