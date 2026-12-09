import { v2 as cloudinary } from 'cloudinary';
import type { CloudinaryCredentials } from './cloudinary-url';

export interface ImageStorage {
  /** Stores the image and returns a public https URL for it. */
  upload(image: { buffer: Buffer; userId: string }): Promise<{ url: string }>;
}

export function createCloudinaryStorage(credentials: CloudinaryCredentials): ImageStorage {
  cloudinary.config({
    cloud_name: credentials.cloudName,
    api_key: credentials.apiKey,
    api_secret: credentials.apiSecret,
    secure: true,
  });

  return {
    upload: ({ buffer, userId }) =>
      new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          { folder: `collab-editor/users/${userId}`, resource_type: 'image' },
          (error, result) => {
            if (error || !result) {
              reject(error ?? new Error('Cloudinary returned no result'));
              return;
            }
            resolve({ url: result.secure_url });
          },
        );
        stream.end(buffer);
      }),
  };
}
