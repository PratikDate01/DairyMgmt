import fs from 'fs';
import mongoose from 'mongoose';
import { validateImageFileOnDisk } from '../utils/imageValidation.js';

const BUCKET_NAME = 'gauseva_images';

const getGridFSBucket = () => {
  if (!mongoose.connection.db) {
    throw new Error('Database connection is not ready for GridFS storage.');
  }
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET_NAME });
};

/**
 * @desc    Upload a single image (up to 50 MB) to MongoDB GridFS via streaming
 * @route   POST /api/uploads/image
 * @access  Private (Authenticated users)
 */
export const uploadImage = async (req, res) => {
  const tempPath = req.file?.path;
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file provided.'
      });
    }

    const { mimeType } = await validateImageFileOnDisk(tempPath, req.file.size);
    const bucket = getGridFSBucket();

    const safeExt = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const uniqueFilename = `${req.user.id}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}.${safeExt}`;

    const fileId = await new Promise((resolve, reject) => {
      const uploadStream = bucket.openUploadStream(uniqueFilename, {
        contentType: mimeType,
        metadata: {
          uploadedBy: req.user.id,
          role: req.user.role,
          originalName: req.file.originalname,
          mimeType,
          size: req.file.size,
          uploadedAt: new Date()
        }
      });

      const readStream = fs.createReadStream(tempPath);
      readStream.on('error', reject);
      uploadStream.on('error', reject);
      uploadStream.on('finish', () => resolve(uploadStream.id));
      readStream.pipe(uploadStream);
    });

    return res.status(201).json({
      success: true,
      message: 'Image uploaded successfully.',
      data: {
        fileId: fileId.toString(),
        imageUrl: `/api/uploads/image/${fileId.toString()}`,
        mimeType,
        size: req.file.size
      }
    });
  } catch (error) {
    const status = error.message?.includes('50 MB') ? 413 : 400;
    return res.status(status).json({
      success: false,
      message: error.message || 'Image upload failed.'
    });
  } finally {
    if (tempPath) {
      fs.promises.unlink(tempPath).catch(() => {});
    }
  }
};

/**
 * @desc    Stream an uploaded image from MongoDB GridFS
 * @route   GET /api/uploads/image/:id
 * @access  Public (unguessable ObjectId; nosniff header enforced)
 */
export const getUploadedImage = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid image ID.' });
    }

    const objectId = new mongoose.Types.ObjectId(id);
    const bucket = getGridFSBucket();
    const files = await bucket.find({ _id: objectId }).toArray();

    if (!files || files.length === 0) {
      return res.status(404).json({ success: false, message: 'Image not found.' });
    }

    const fileDoc = files[0];
    res.setHeader('Content-Type', fileDoc.contentType || fileDoc.metadata?.mimeType || 'image/jpeg');
    res.setHeader('Content-Length', fileDoc.length);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const downloadStream = bucket.openDownloadStream(objectId);
    downloadStream.on('error', () => {
      if (!res.headersSent) {
        res.status(404).json({ success: false, message: 'Failed to stream image.' });
      }
    });
    downloadStream.pipe(res);
  } catch (error) {
    console.error('Error streaming image:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve image.' });
  }
};

/**
 * @desc    Delete an uploaded image from MongoDB GridFS (owner or admin only)
 * @route   DELETE /api/uploads/image/:id
 * @access  Private
 */
export const deleteUploadedImage = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid image ID.' });
    }

    const objectId = new mongoose.Types.ObjectId(id);
    const bucket = getGridFSBucket();
    const files = await bucket.find({ _id: objectId }).toArray();

    if (!files || files.length === 0) {
      return res.status(404).json({ success: false, message: 'Image not found.' });
    }

    const ownerId = files[0].metadata?.uploadedBy;
    if (req.user.role !== 'admin' && ownerId !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You can only delete images you uploaded.'
      });
    }

    await bucket.delete(objectId);
    return res.status(200).json({ success: true, message: 'Image deleted successfully.' });
  } catch (error) {
    console.error('Error deleting image:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete image.' });
  }
};
