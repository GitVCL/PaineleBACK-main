// src/services/assinatura.service.js
//
// Camada comercial do Painelé. O backend principal atua como PONTE para os
// microsserviços de pagamento (stripe-gateway / woovi-gateway) e mantém apenas
// um ESPELHO local da assinatura de cada usuário, usado para liberar/limitar
// funcionalidades por plano.
//
// Planos: PRO (R$ 89,90) e PREMIUM (R$ 149,90).
// Regra de expiração: bloqueio total — a conta só volta a funcionar após
// renovação.

import prisma from './prisma.service.js';
import { getPlano, listarPlanos, planoEfetivo } from '../config/planos.js';
import {
  gatewayRequest,
  isGatewayConfigured,
  tenantExternalId,
  subscriptionExternalId,
  PROVIDERS_SUPORTADOS
} from './gateway.service.js';

const DIAS_VIGENCIA = 30;

// Valores persistidos em User.statusPagamento que representam bloqueio.
const STATUS_BLOQUEIO = ['INATIVO', 'BLOQUEADO'];

function httpError(status, message, extra = {}) {
  const error = new Error(message);
  error.status = status;
  Object.assign(error, extra);
  return error;
}

// ---------------------------------------------------------------------------
// Leitura / status
// ---------------------------------------------------------------------------

export function planosDisponiveis() {
  return listarPlanos();
}

export function gatewaysDisponiveis() {
  return PROVIDERS_SUPORTADOS.map((provider) => ({
    provider,
    configurado: isGatewayConfigured(provider)
  }));
}

export function estaExpirada(usuario) {
  if (!usuario?.planoExpiraEm) return false;
  return new Date(usuario.planoExpiraEm).getTime() <= Date.now();
}

function estaBloqueada(usuario) {
  if (!usuario) return true;
  return (
    ['bloqueado', 'inativa'].includes(String(usuario.assinatura || '').toLowerCase()) ||
    STATUS_BLOQUEIO.includes(usuario.statusPagamento)
  );
}

export async function obterStatus(usuarioId) {
  const usuario = await prisma.user.findUnique({
    where: { id: usuarioId },
    select: {
      id: true,
      assinatura: true,
      planoExpiraEm: true,
      statusPagamento: true,
      assinaturaPaga: true,
      proximoVencimento: true
    }
  });

  if (!usuario) throw httpError(404, 'Usuário não encontrado');

  const assinaturaAtiva = await prisma.assinatura.findFirst({
    where: { usuarioId, status: 'ATIVA' },
    orderBy: { criadoEm: 'desc' }
  });

  const plano = planoEfetivo(usuario.assinatura);
  const bloqueada = estaBloqueada(usuario);
  const expirada = estaExpirada(usuario);

  // Contas legadas ("eterna"/cortesia) permanecem ATIVAS: só bloqueamos quem
  // está explicitamente cancelado/bloqueado ou com a data de expiração vencida.
  let situacao = 'ATIVA';
  if (bloqueada) situacao = 'BLOQUEADA';
  else if (expirada) situacao = 'EXPIRADA';

  return {
    plano: plano?.id || null,
    planoNome: plano?.nome || (situacao === 'ATIVA' ? 'Cortesia' : null),
    temFuncionarios: plano ? plano.temFuncionarios : true,
    temComissoes: plano ? plano.temComissoes : true,
    situacao,
    ativa: situacao === 'ATIVA',
    expiraEm: usuario.planoExpiraEm,
    proximoVencimento: usuario.proximoVencimento,
    assinaturaId: assinaturaAtiva?.id || null,
    precoMensal: assinaturaAtiva?.precoMensal ?? plano?.preco ?? null
  };
}

export async function obterHistorico(usuarioId) {
  const registros = await prisma.pagamento.findMany({
    where: { usuarioId },
    orderBy: { criadoEm: 'desc' },
    take: 50,
    include: { assinatura: { select: { plano: true, status: true } } }
  });

  return registros.map((p) => ({
    id: p.id,
    plano: p.assinatura?.plano || null,
    valor: p.valor,
    moeda: p.moeda,
    status: p.status,
    metodoPagamento: p.metodoPagamento,
    dataPagamento: p.dataPagamento,
    criadoEm: p.criadoEm
  }));
}

// ---------------------------------------------------------------------------
// Checkout (proxy para os gateways)
// ---------------------------------------------------------------------------

export async function criarCheckout({ usuarioId, planoId, provider = 'stripe', documento = null }) {
  const plano = getPlano(planoId);
  if (!plano) {
    throw httpError(400, 'Plano inválido. Use PRO ou PREMIUM.', { code: 'invalid_plan' });
  }
  if (!PROVIDERS_SUPORTADOS.includes(provider)) {
    throw httpError(400, 'Gateway de pagamento inválido.', { code: 'invalid_provider' });
  }

  const usuario = await prisma.user.findUnique({
    where: { id: usuarioId },
    select: { id: true, nome: true, email: true, telefone: true }
  });
  if (!usuario) throw httpError(404, 'Usuário não encontrado');

  if (!isGatewayConfigured(provider)) {
    throw httpError(503, 'Gateway de pagamento ainda não configurado.', {
      code: 'gateway_not_configured',
      provider
    });
  }

  const externalId = subscriptionExternalId(usuario.id, plano.id);
  const metadata = {
    usuarioId: usuario.id,
    plano: plano.id,
    nome: usuario.nome,
    email: usuario.email
  };

  // Contrato real de `POST /v1/subscriptions` de cada microsserviço:
  //   stripe: exige `customer_id` (o mandato referencia um cliente já criado).
  //   woovi:  exige `customer {name, tax_id}`, `frequency` e `day_generate_charge`.
  let resposta;
  if (provider === 'stripe') {
    const cliente = await gatewayRequest(provider, 'post', '/v1/customers', {
      data: { external_id: tenantExternalId(usuario.id), name: usuario.nome, email: usuario.email }
    });
    const customerId = cliente?.customer?.id || cliente?.id;
    if (!customerId) {
      throw httpError(502, 'Gateway não retornou o cliente do pagamento.', {
        code: 'gateway_invalid_response',
        provider
      });
    }

    resposta = await gatewayRequest(provider, 'post', '/v1/subscriptions', {
      data: {
        external_id: externalId,
        customer_id: customerId,
        method: 'card',
        amount_cents: plano.precoCentavos,
        currency: 'BRL',
        metadata
      }
    });
  } else {
    // Pix (Woovi) exige CPF/CNPJ do responsável para emitir a cobrança.
    const taxId = String(documento || '').replace(/\D/g, '');
    if (taxId.length < 11) {
      throw httpError(400, 'Informe o CPF/CNPJ do responsável para pagamento via Pix.', {
        code: 'missing_tax_id',
        provider
      });
    }

    resposta = await gatewayRequest(provider, 'post', '/v1/subscriptions', {
      data: {
        external_id: externalId,
        customer: {
          name: usuario.nome,
          tax_id: taxId,
          email: usuario.email,
          ...(usuario.telefone ? { phone: usuario.telefone } : {})
        },
        amount_cents: plano.precoCentavos,
        frequency: 'monthly',
        day_generate_charge: Math.min(new Date().getDate(), 28),
        description: `Assinatura Painelé ${plano.nome}`
      }
    });
  }

  return {
    provider,
    plano: plano.id,
    precoCentavos: plano.precoCentavos,
    externalId,
    checkoutUrl:
      resposta?.payment_link_url || resposta?.qr_code_image_url || resposta?.checkout_url || resposta?.url || null,
    brCode: resposta?.br_code || null,
    qrCodeImageUrl: resposta?.qr_code_image_url || null,
    paymentLinkUrl: resposta?.payment_link_url || null,
    expiresAt: resposta?.expires_at || null,
    subscriptionId: resposta?.id || null,
    status: resposta?.status || 'pending'
  };
}

// ---------------------------------------------------------------------------
// Ativação / expiração / cancelamento
// ---------------------------------------------------------------------------

// Ativa (ou renova) o plano de um usuário. Chamado pelo webhook de pagamento
// confirmado. Mantém apenas uma assinatura ATIVA por usuário.
export async function confirmarPagamento({
  usuarioId,
  planoId,
  provider = null,
  providerRef = null,
  valorCentavos = null,
  metodoPagamento = null
}) {
  const plano = getPlano(planoId);
  if (!plano) {
    throw httpError(400, 'Plano inválido no pagamento.', { code: 'invalid_plan' });
  }

  const dataInicio = new Date();
  const dataFim = new Date(dataInicio.getTime() + DIAS_VIGENCIA * 24 * 60 * 60 * 1000);
  const valor = (valorCentavos ?? plano.precoCentavos) / 100;

  const assinatura = await prisma.$transaction(async (tx) => {
    await tx.assinatura.updateMany({
      where: { usuarioId, status: 'ATIVA' },
      data: { status: 'CANCELADA' }
    });

    const nova = await tx.assinatura.create({
      data: {
        usuarioId,
        plano: plano.id,
        status: 'ATIVA',
        dataInicio,
        dataFim,
        precoMensal: plano.preco,
        provider,
        providerRef
      }
    });

    await tx.pagamento.create({
      data: {
        usuarioId,
        assinaturaId: nova.id,
        status: 'APROVADO',
        valor,
        moeda: 'BRL',
        metodoPagamento,
        dataVencimento: dataInicio,
        dataPagamento: dataInicio
      }
    });

    return nova;
  });

  // A conta vive no auth-service e é atualizada fora da transação (o `tx` do
  // Prisma não conhece o cliente de identidade injetado em `prisma.user`).
  await prisma.user.update({
    where: { id: usuarioId },
    data: {
      assinatura: plano.id.toLowerCase(),
      planoExpiraEm: dataFim,
      statusPagamento: 'PAGO',
      assinaturaPaga: true,
      proximoVencimento: dataFim
    }
  });

  return assinatura;
}

export async function cancelarAssinatura(usuarioId) {
  const assinatura = await prisma.assinatura.findFirst({
    where: { usuarioId, status: 'ATIVA' },
    orderBy: { criadoEm: 'desc' }
  });

  if (!assinatura) {
    throw httpError(404, 'Nenhuma assinatura ativa encontrada.', {
      code: 'no_active_subscription'
    });
  }

  // Best-effort: pede o cancelamento no gateway, mas não impede o cancelamento
  // local caso o gateway esteja indisponível.
  if (assinatura.provider && assinatura.providerRef && isGatewayConfigured(assinatura.provider)) {
    try {
      await gatewayRequest(assinatura.provider, 'delete', `/v1/subscriptions/${assinatura.providerRef}`);
    } catch (error) {
      console.warn(`⚠️ Não foi possível cancelar no gateway "${assinatura.provider}":`, error.message);
    }
  }

  await prisma.assinatura.update({ where: { id: assinatura.id }, data: { status: 'CANCELADA' } });
  // A conta vive no auth-service: atualizada fora da transação local.
  await prisma.user.update({
    where: { id: usuarioId },
    data: {
      assinatura: 'inativa',
      statusPagamento: 'INATIVO',
      assinaturaPaga: false,
      planoExpiraEm: null,
      proximoVencimento: null
    }
  });

  return { id: assinatura.id, status: 'CANCELADA' };
}

// Normaliza o estado das assinaturas vencidas (executado por cron/admin).
export async function verificarAssinaturasExpiradas() {
  const agora = new Date();

  const expiradas = await prisma.assinatura.findMany({
    where: { status: 'ATIVA', dataFim: { not: null, lte: agora } },
    select: { id: true, usuarioId: true }
  });

  for (const assinatura of expiradas) {
    await prisma.assinatura.update({ where: { id: assinatura.id }, data: { status: 'EXPIRADA' } });
    // A conta vive no auth-service: atualizada fora da transação local.
    await prisma.user.update({
      where: { id: assinatura.usuarioId },
      data: {
        assinatura: 'inativa',
        statusPagamento: 'INATIVO',
        assinaturaPaga: false,
        planoExpiraEm: null,
        proximoVencimento: null
      }
    });
  }

  return { expiradas: expiradas.length };
}

// ---------------------------------------------------------------------------
// Webhooks de pagamento (stripe-gateway / woovi-gateway)
// ---------------------------------------------------------------------------

// Deriva o tenant/plano a partir do external_id no formato
// `barbershop:{usuarioId}:{PLANO}:{timestamp}`.
function parseExternalId(externalId) {
  if (!externalId || typeof externalId !== 'string') return null;
  const partes = externalId.split(':');
  if (partes.length < 3 || partes[0] !== 'barbershop') return null;
  return { usuarioId: partes[1], plano: partes[2] };
}

const EVENTOS_ATIVACAO = [
  'charge.paid',
  'charge.completed',
  'checkout.completed',
  'payment.succeeded',
  'subscription.active',
  'subscription.paid',
  'subscription.authorized',
  'mandate.authorized'
];

const EVENTOS_BLOQUEIO = [
  'charge.expired',
  'charge.failed',
  'charge.refunded',
  'subscription.expired',
  'subscription.canceled',
  'subscription.cancelled'
];

function mapearStatusEvento(eventType, data) {
  const tipo = String(eventType || '').toLowerCase();
  if (EVENTOS_ATIVACAO.some((e) => tipo.includes(e))) return 'ATIVA';
  if (EVENTOS_BLOQUEIO.some((e) => tipo.includes(e))) return 'EXPIRADA';

  const status = String(data?.status || '').toLowerCase();
  if (['active', 'paid', 'authorized', 'approved', 'completed'].includes(status)) return 'ATIVA';
  if (['expired', 'failed', 'canceled', 'cancelled', 'refunded', 'inactive'].includes(status)) {
    return 'EXPIRADA';
  }
  return null;
}

// Processa o evento neutro recebido do gateway. O payload ainda pode variar
// até a API definitiva ser fornecida — por isso a leitura é tolerante a nomes.
export async function processarWebhookPagamento(provider, event) {
  const eventType = event?.event || event?.type || event?.eventType || 'unknown';
  const data = event?.data || event?.payload || event || {};
  const metadata = data?.metadata || event?.metadata || {};
  const externalId = data?.external_id || event?.external_id || metadata.external_id || null;

  const parsed = parseExternalId(externalId);
  const usuarioId = metadata.usuarioId || parsed?.usuarioId || null;
  const planoId = metadata.plano || parsed?.plano || null;

  const status = mapearStatusEvento(eventType, data);
  if (!status) return { ignorado: true, eventType };
  if (!usuarioId) return { ignorado: true, eventType, motivo: 'external_id sem usuarioId' };

  if (status === 'ATIVA') {
    await confirmarPagamento({
      usuarioId,
      planoId,
      provider,
      providerRef: data?.id || data?.subscription_id || null,
      valorCentavos: data?.amount_cents ?? null,
      metodoPagamento: data?.method || null
    });
    return { aplicado: true, status: 'ATIVA' };
  }

  await prisma.user
    .update({
      where: { id: usuarioId },
      data: {
        assinatura: 'inativa',
        statusPagamento: 'INATIVO',
        assinaturaPaga: false,
        planoExpiraEm: null,
        proximoVencimento: null
      }
    })
    .catch(() => {});

  return { aplicado: true, status: 'EXPIRADA' };
}
