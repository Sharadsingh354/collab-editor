export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/** Parses cloudinary://API_KEY:API_SECRET@CLOUD_NAME, the format Cloudinary's dashboard gives you. */
export function parseCloudinaryUrl(value: string): CloudinaryCredentials {
  const malformed = new Error(
    'CLOUDINARY_URL must look like cloudinary://API_KEY:API_SECRET@CLOUD_NAME',
  );

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw malformed;
  }
  if (url.protocol !== 'cloudinary:' || !url.hostname || !url.username || !url.password) {
    throw malformed;
  }

  return {
    cloudName: url.hostname,
    apiKey: decodeURIComponent(url.username),
    apiSecret: decodeURIComponent(url.password),
  };
}
