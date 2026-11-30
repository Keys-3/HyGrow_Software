import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { HttpError } from '../utils/errors.js';

import {
  saveTempImage,
  deleteTempImage,
} from '../utils/tempFile.js';

import {
  detectDisease,
} from '../services/gradioService.js';

import {
  normalizeResult,
} from '../utils/formatter.js';

export function createDiseaseDetection(detect = detectDisease) {
  return async (req, res) => {
    let tempPath = null;

    try {
      const { imageBase64 } = req.body ?? {};
      if (!imageBase64) return res.status(400).json({ success: false, error: 'No image supplied.' });
      tempPath = await saveTempImage(imageBase64);
      const result = normalizeResult(await detect(tempPath));
      res.json({ success: true, result });
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 502;
      const message = error instanceof HttpError ? error.message : 'Disease detection is unavailable. Please try again later.';
      res.status(status).json({ success: false, error: message, message });
    } finally {
      await deleteTempImage(tempPath);
    }
  };
}

const router = express.Router();
router.use(requireAuth);
router.post('/disease-detect', createDiseaseDetection());

export default router;
