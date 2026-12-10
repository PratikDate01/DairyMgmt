import axios from 'axios';

const API_ORIGIN = import.meta.env.VITE_API_URL || 'http://localhost:5000';
export const MAX_IMAGE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

export const formatFileSize = (bytes) => {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const validateImageFile = (file, t) => {
  if (!file) {
    return t ? t('common:upload.noFile', 'Please select an image file.') : 'Please select an image file.';
  }
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(file.type)) {
    return t
      ? t('common:upload.invalidFormat', 'Invalid image format. Please select a JPG, PNG, or WEBP image.')
      : 'Invalid image format. Please select a JPG, PNG, or WEBP image.';
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return t
      ? t('common:upload.maxSizeError', 'Maximum image size is 50 MB')
      : 'Maximum image size is 50 MB';
  }
  return null;
};

export const resolveImageUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('/api/')) return `${API_ORIGIN}${url}`;
  return url;
};

export const uploadService = {
  async uploadImage(file, token, onProgress) {
    const formData = new FormData();
    formData.append('image', file);

    const response = await axios.post(`${API_ORIGIN}/api/uploads/image`, formData, {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'multipart/form-data'
      },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      }
    });

    const data = response.data;
    if (!data?.success || !data?.data?.imageUrl) {
      throw new Error(data?.message || 'Upload failed. Please try again.');
    }
    return {
      ...data.data,
      resolvedUrl: resolveImageUrl(data.data.imageUrl)
    };
  }
};
