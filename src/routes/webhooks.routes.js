// src/routes/webhooks.routes.js
//
// Webhooks de ENTRADA dos gateways. Montado ANTES de `express.json()` para que o
// corpo chegue CRU (Buffer) e o HMAC SHA-256 (`x-gateway-signature`) possa ser
// validado byte a byte.

import express from 'express';
import { webhookGateway } from '../controllers/assinatura.controller.js';

const router = express.Router();

const rawJson = express.raw({ type: 'application/json', limit: '1mb' });

router.post('/stripe-gateway', rawJson, webhookGateway('stripe'));
router.post('/woovi-gateway', rawJson, webhookGateway('woovi'));

export default router;
