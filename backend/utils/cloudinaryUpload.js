/**
 * Cloudinary Signed REST Upload Helper (Zero extra dependencies — Node 22 native fetch/FormData/crypto)
 *
 * Required env vars in backend/.env:
 *   CLOUDINARY_CLOUD_NAME=...
 *   CLOUDINARY_API_KEY=...
 *   CLOUDINARY_API_SECRET=...
 */

const crypto = require('crypto');

const getCloudinaryConfig = () => {
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();
  return { cloudName, apiKey, apiSecret };
};

const isCloudinaryConfigured = () => {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  return Boolean(cloudName && apiKey && apiSecret);
};

const signParams = (params, apiSecret) => {
  const serialized = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${serialized}${apiSecret}`).digest('hex');
};

/**
 * Upload an image Buffer directly to Cloudinary via signed upload API.
 */
const uploadImageBufferToCloudinary = async (buffer, { mimetype = 'image/jpeg', folder = 'lbs-school/teachers', publicId } = {}) => {
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error('Cloudinary environment variables are not configured.');
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const paramsToSign = { folder, timestamp };
  if (publicId) paramsToSign.public_id = publicId;
  const signature = signParams(paramsToSign, apiSecret);

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimetype }), publicId || 'photo');
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  if (publicId) form.append('public_id', publicId);
  form.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;
  const response = await fetch(endpoint, { method: 'POST', body: form });
  const data = await response.json().catch(() => ({}));

  if (!response.ok || !data.secure_url) {
    const errMsg = data?.error?.message || `Cloudinary upload failed (HTTP ${response.status})`;
    const err = new Error(errMsg);
    err.statusCode = 502;
    throw err;
  }

  return {
    secureUrl: data.secure_url,
    publicId: data.public_id || '',
  };
};

/**
 * Best-effort delete of an existing Cloudinary image by publicId.
 */
const deleteCloudinaryImage = async (publicId) => {
  if (!publicId || !isCloudinaryConfigured()) return;
  const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signParams({ public_id: publicId, timestamp }, apiSecret);

  const form = new FormData();
  form.append('public_id', publicId);
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`;
  await fetch(endpoint, { method: 'POST', body: form }).catch(() => {});
};

module.exports = {
  isCloudinaryConfigured,
  uploadImageBufferToCloudinary,
  deleteCloudinaryImage,
};
