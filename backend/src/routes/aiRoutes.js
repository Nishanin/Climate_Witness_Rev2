/**
 * CLIMORA — AI Routes (Nugen Inference)
 * PCCOE Indradhanu Hackathon 2026 — AI for Greener Tomorrow
 */

import { Router } from 'express';
import { aiController } from '../controllers/aiController.js';

export const aiRoutes = Router();

aiRoutes.post('/ai/interpret-report', aiController.interpretReport);
aiRoutes.get('/ai/status', aiController.getStatus);

export default aiRoutes;

