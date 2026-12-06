// src/services/gateway.service.js
//
// Ponte server-to-server para os microsserviços de pagamento
// (stripe-gateway e woovi-gateway).
//
// Regras de ouro (ver TUTORIAL-PAINELE-auth-stripe-woovi.md):
//   - O backend principal NUNCA guarda chave de gateway: apenas repassa
//     chamadas autenticadas pelo header `X-Api-Key`.
//   - O `external_id` do tenant no gateway segue o padrão
//     `barbershop:{tenantId}`.
//   - Webhooks recebidos são validados por HMAC SHA-256 no header
//     `x-gateway-signature`, em tempo constante.
//
// Enquanto as URLs/chaves não forem fornecidas, `isGatewayConfigured`
// retorna false e as chamadas falham de forma controlada (503).

import axios from 'axios';
import crypto from 'crypto';

const PROVIDERS = {
  stripe: () => ({
    baseUrl: process.env.STRIPE_GATEWAY_URL,
    apiKey: process.env.STRIPE_GATEWAY_API_KEY,
    webhookSecret: process.env.STRIPE_GATEWAY_WEBHOOK_SECRET
  }),
  woovi: () => ({
    baseUrl: process.env.WOOVI_GATEWAY_URL,
    apiKey: process.env.WOOVI_GATEWAY_API_KEY,
    webhookSecret: process.env.WOOVI_GATEWAY_WEBHOOK_SECRET
  })
};

export const PROVIDERS_SUPORTADOS = Object.keys(PROVIDERS);

export function getGatewayConfig(provider) {
  const factory = PROVIDERS[provider];
  return factory ? factory() : null;
}

export function isGatewayConfigured(provider) {
  const cfg = getGatewayConfig(provider);
  return Boolean(cfg && cfg.baseUrl && cfg.apiKey);
}

// Identificador do tenant no gateway: barbershop:{tenantId}
export function tenantExternalId(tenantId) {
  return `barbershop:${tenantId}`;
}

// O external_id da assinatura carrega o tenant e o plano, permitindo que o
// backend se auto-identifique ao receber o webhook, sem confiar em payload:
//   barbershop:{tenantId}:{PLANO}:{timestamp}
export function subscriptionExternalId(tenantId, planoId) {
  return `${tenantExternalId(tenantId)}:${planoId}:${Date.now()}`;
}

function criarCliente(provider) {
  const cfg = getGatewayConfig(provider);
  if (!cfg || !cfg.baseUrl || !cfg.apiKey) {
    const error = new Error(`Gateway "${provider}" ainda não configurado.`);
    error.status = 503;
    error.code = 'gateway_not_configured';
    error.provider = provider;
    throw error;
  }
  return axios.create({
    baseURL: String(cfg.baseUrl).replace(/\/+$/, ''),
    timeout: 15000,
    headers: {
      'X-Api-Key': cfg.apiKey,
      'Content-Type': 'application/json'
    }
  });
}

export async function gatewayRequest(provider, method, path, { data, params, headers } = {}) {
  const client = criarCliente(provider);
  try {
    const response = await client.request({ method, url: path, data, params, headers });
    return response.data;
  } catch (error) {
    const upstreamStatus = error.response?.status;
    const detalhe =
      error.response?.data?.detail ||
      error.response?.data?.message ||
      error.message;

    const wrapped = new Error(`Falha ao chamar o gateway "${provider}": ${detalhe}`);
    wrapped.code = 'gateway_unavailable';
    wrapped.provider = provider;
    wrapped.upstreamStatus = upstreamStatus;
    wrapped.status = upstreamStatus === 503 ? 503 : 502;
    throw wrapped;
  }
}

// Valida a assinatura HMAC SHA-256 (`x-gateway-signature`) do webhook recebido.
// Comparação em tempo constante. Falha fechada: se o segredo não estiver
// configurado, o webhook é recusado.
export function verifyGatewaySignature(provider, rawBody, signatureHeader) {
  const cfg = getGatewayConfig(provider);
  if (!cfg || !cfg.webhookSecret) return false;
  if (!rawBody || !signatureHeader) return false;

  const esperado = crypto
    .createHmac('sha256', cfg.webhookSecret)
    .update(rawBody)
    .digest('hex');

  const recebido = String(signatureHeader).trim().replace(/^sha256=/, '');
  const a = Buffer.from(esperado, 'utf8');
  const b = Buffer.from(recebido, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
