import { webPushService } from '../services/webPushService.js';
import { AppError } from '../middleware/errorHandler.js';

export const pushController = {
  /**
   * GET /api/v1/push/vapid-public-key
   */
  async getVapidPublicKey(_req, res, next) {
    try {
      const data = webPushService.getPublicVapidKey();
      return res.status(200).json({ status: 'success', data });
    } catch (err) {
      next(err);
    }
  },

  /**
   * POST /api/v1/push/subscriptions
   */
  async subscribe(req, res, next) {
    try {
      if (!req.reporterRef) {
        throw new AppError('UNAUTHORIZED', 'Valid anonymous session is required', 401);
      }
      const result = await webPushService.subscribe({
        reporterRef: req.reporterRef,
        subscription: req.body,
        userAgent: req.headers['user-agent'] || null
      });
      return res.status(201).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  },

  /**
   * DELETE /api/v1/push/subscriptions
   */
  async unsubscribe(req, res, next) {
    try {
      if (!req.reporterRef) {
        throw new AppError('UNAUTHORIZED', 'Valid anonymous session is required', 401);
      }
      const endpoint = req.body?.endpoint;
      const result = await webPushService.unsubscribe({
        reporterRef: req.reporterRef,
        endpoint
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      next(err);
    }
  }
};

export default pushController;
