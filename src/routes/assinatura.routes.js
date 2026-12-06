// src/routes/assinatura.routes.js
//
// Rotas comerciais da assinatura. As públicas expõem catálogo e status dos
// gateways; as demais exigem autenticação (verificaToken).

import express from 'express';
import { verificaTokenFlexivel } from '../middlewares/verificaToken.js';
import {
  listarPlanos,
  obterGateways,
  obterStatus,
  obterHistorico,
  criarCheckout,
  cancelarAssinatura
} from '../controllers/assinatura.controller.js';

const router = express.Router();

// --- Públicas ---
router.get('/planos', listarPlanos);
router.get('/gateways', obterGateways);

// --- Autenticadas ---
// Usa verificaTokenFlexivel: a tela de assinatura/renovação precisa continuar
// acessível mesmo quando a conta está expirada/bloqueada.
router.get('/status', verificaTokenFlexivel, obterStatus);
router.get('/historico', verificaTokenFlexivel, obterHistorico);
router.post('/checkout', verificaTokenFlexivel, criarCheckout);
router.post('/cancelar', verificaTokenFlexivel, cancelarAssinatura);

export default router;
