// src/controllers/assinatura.controller.js
//
// Camada HTTP da assinatura. O backend principal NÃO fala com Stripe/Woovi
// diretamente: ele é uma ponte para os microsserviços (stripe-gateway /
// woovi-gateway) e mantém um espelho local do estado da assinatura.
//
// Planos: PRO (R$ 89,90) e PREMIUM (R$ 149,90). Assinatura expirada => bloqueio
// total (a conta só volta com renovação).

import * as assinaturaService from '../services/assinatura.service.js';
import { verifyGatewaySignature } from '../services/gateway.service.js';

// Converte o erro (com .status/.code) em resposta HTTP.
function responderErro(res, error, contexto) {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (status >= 500) {
    console.error(`❌ ${contexto}:`, error);
  }
  const body = { status, message: error?.message || 'Erro interno do servidor' };
  if (error?.code) body.code = error.code;
  if (error?.provider) body.provider = error.provider;
  return res.status(status).json(body);
}

// ---------------------------------------------------------------------------
// Rotas públicas
// ---------------------------------------------------------------------------

// GET /api/assinaturas/planos
export const listarPlanos = async (_req, res) => {
  try {
    res.json({ status: 200, planos: assinaturaService.planosDisponiveis() });
  } catch (error) {
    responderErro(res, error, 'Erro ao listar planos');
  }
};

// GET /api/assinaturas/gateways
export const obterGateways = async (_req, res) => {
  try {
    res.json({ status: 200, gateways: assinaturaService.gatewaysDisponiveis() });
  } catch (error) {
    responderErro(res, error, 'Erro ao listar gateways');
  }
};

// ---------------------------------------------------------------------------
// Rotas autenticadas
// ---------------------------------------------------------------------------

// GET /api/assinaturas/status
export const obterStatus = async (req, res) => {
  try {
    const assinatura = await assinaturaService.obterStatus(req.usuarioId);
    res.json({ status: 200, assinatura });
  } catch (error) {
    responderErro(res, error, 'Erro ao obter status da assinatura');
  }
};

// GET /api/assinaturas/historico
export const obterHistorico = async (req, res) => {
  try {
    const historico = await assinaturaService.obterHistorico(req.usuarioId);
    res.json({ status: 200, historico });
  } catch (error) {
    responderErro(res, error, 'Erro ao obter histórico');
  }
};

// POST /api/assinaturas/checkout
//   { planoId: 'PRO'|'PREMIUM', provider?: 'stripe'|'woovi', documento?: 'CPF/CNPJ' }
export const criarCheckout = async (req, res) => {
  try {
    const { planoId, provider, documento } = req.body || {};
    if (!planoId) {
      return res.status(400).json({ status: 400, message: 'Informe o plano (PRO ou PREMIUM).' });
    }
    const checkout = await assinaturaService.criarCheckout({
      usuarioId: req.usuarioId,
      planoId,
      ...(provider ? { provider } : {}),
      ...(documento ? { documento } : {})
    });
    res.status(201).json({ status: 201, checkout });
  } catch (error) {
    responderErro(res, error, 'Erro ao criar checkout');
  }
};

// POST /api/assinaturas/cancelar
export const cancelarAssinatura = async (req, res) => {
  try {
    const assinatura = await assinaturaService.cancelarAssinatura(req.usuarioId);
    res.json({ status: 200, message: 'Assinatura cancelada com sucesso.', assinatura });
  } catch (error) {
    responderErro(res, error, 'Erro ao cancelar assinatura');
  }
};

// ---------------------------------------------------------------------------
// Webhooks dos gateways (body CRU + HMAC SHA-256 em `x-gateway-signature`)
// ---------------------------------------------------------------------------

// Os gateways entregam o evento do outbox em dois formatos:
//   stripe: { topic, aggregate_type, aggregate_id, payload, created_at }
//   woovi:  { event_type, payload, created_at }
// O `payload.external_id` segue `barbershop:{usuarioId}:{PLANO}:{timestamp}`.
function normalizarEventoGateway(body) {
  const payload = body?.payload || body?.data || {};
  return {
    event: body?.topic || body?.event_type || body?.event || body?.type || null,
    data: payload,
    external_id: payload.external_id || body?.external_id || null,
    metadata: payload.metadata || body?.metadata || {}
  };
}

export const webhookGateway = (provider) => async (req, res) => {
  try {
    // `req.body` é Buffer (express.raw) — precisamos dos bytes exatos para o HMAC.
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const assinatura = req.headers['x-gateway-signature'];

    if (!verifyGatewaySignature(provider, rawBody, assinatura)) {
      return res.status(401).json({ status: 401, message: 'Assinatura do webhook inválida.' });
    }

    let evento;
    try {
      evento = JSON.parse(rawBody.toString('utf8') || '{}');
    } catch {
      return res.status(400).json({ status: 400, message: 'Payload de webhook inválido.' });
    }

    const resultado = await assinaturaService.processarWebhookPagamento(
      provider,
      normalizarEventoGateway(evento)
    );

    res.json({ status: 200, recebido: true, ...resultado });
  } catch (error) {
    responderErro(res, error, `Erro no webhook "${provider}"`);
  }
};
