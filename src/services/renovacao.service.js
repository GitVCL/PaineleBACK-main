// src/services/renovacao.service.js
//
// Fluxo manual de assinatura via Pix: o usuário escolhe o plano e envia uma
// solicitação; o admin confere o Pix recebido e aprova (ou rejeita). Ao
// aprovar, o plano é ativado por 30 dias via confirmarPagamento() — a mesma
// rotina usada pelos webhooks dos gateways.
//
// Este fluxo existe enquanto o gateway automático (Stripe/Woovi) não está
// conectado.

import prisma from './prisma.service.js';
import { getPlano } from '../config/planos.js';
import { confirmarPagamento } from './assinatura.service.js';

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

// Ao gerar a solicitação, o usuário recebe uma janela temporária de acesso para
// que o administrador receba a notificação e libere a assinatura. Se o admin não
// aprovar dentro dessa janela, o acesso volta a expirar automaticamente.
const ACESSO_TEMPORARIO_MINUTOS = 259;

// Limite de solicitações de pagamento por usuário em uma janela de 24 horas.
const LIMITE_SOLICITACOES_24H = 2;
const JANELA_LIMITE_MS = 24 * 60 * 60 * 1000;

// Chave Pix estática exibida ao usuário (configurável por ambiente).
function chavePixConfigurada() {
  return process.env.PIX_CHAVE || null;
}

// Estados que representam bloqueio total (espelha assinatura.service.estaBloqueada).
function estaBloqueado(usuario) {
  const assinatura = String(usuario?.assinatura || '').toLowerCase();
  return (
    ['bloqueado', 'inativa'].includes(assinatura) ||
    ['INATIVO', 'BLOQUEADO'].includes(usuario?.statusPagamento)
  );
}

// Libera 259 minutos de assinatura temporária enquanto o admin não aprova o Pix.
// Não reduz um acesso válido mais longo que a própria janela temporária.
async function concederAcessoTemporario(usuarioId, planoId) {
  const usuario = await prisma.user.findUnique({
    where: { id: usuarioId },
    select: { assinatura: true, statusPagamento: true, planoExpiraEm: true }
  });
  if (!usuario) return;

  const agora = Date.now();
  const fimTemporario = new Date(agora + ACESSO_TEMPORARIO_MINUTOS * 60 * 1000);
  const expiraAtual = usuario.planoExpiraEm ? new Date(usuario.planoExpiraEm).getTime() : 0;

  // Já possui acesso válido que duraria mais do que a janela temporária: mantém.
  if (!estaBloqueado(usuario) && expiraAtual > fimTemporario.getTime()) return;

  await prisma.user.update({
    where: { id: usuarioId },
    data: {
      assinatura: String(planoId).toLowerCase(),
      statusPagamento: 'PENDENTE',
      planoExpiraEm: fimTemporario
    }
  });
}

const renovacaoService = {
  // Cria (ou reaproveita) a solicitação pendente do usuário.
  async solicitar(usuarioId, { planoId, observacoes } = {}) {
    const plano = getPlano(planoId);
    if (!plano) throw httpError(400, 'Plano inválido. Use PRO ou PREMIUM.');

    const pendente = await prisma.solicitacaoRenovacao.findFirst({
      where: { usuarioId, status: 'PENDENTE' },
      orderBy: { criadoEm: 'desc' }
    });
    if (pendente) return pendente;

    // Limite de 2 solicitações a cada 24 horas. Solicitações canceladas pelo
    // próprio usuário (para corrigir um plano escolhido por engano) não entram
    // na contagem, permitindo refazer a solicitação.
    const desde = new Date(Date.now() - JANELA_LIMITE_MS);
    const solicitacoes24h = await prisma.solicitacaoRenovacao.count({
      where: { usuarioId, criadoEm: { gte: desde }, status: { not: 'CANCELADA' } }
    });
    if (solicitacoes24h >= LIMITE_SOLICITACOES_24H) {
      throw httpError(
        429,
        'Limite de 2 solicitações de pagamento a cada 24 horas atingido. Tente novamente mais tarde.'
      );
    }

    const solicitacao = await prisma.solicitacaoRenovacao.create({
      data: {
        usuarioId,
        plano: plano.id,
        valor: plano.preco,
        observacoes: observacoes || null,
        chavePix: chavePixConfigurada()
      }
    });

    // Janela temporária de acesso para o admin conferir o Pix e liberar.
    await concederAcessoTemporario(usuarioId, plano.id);

    return solicitacao;
  },

  // Última solicitação do usuário (para mostrar o status na tela de assinatura).
  async minha(usuarioId) {
    return prisma.solicitacaoRenovacao.findFirst({
      where: { usuarioId },
      orderBy: { criadoEm: 'desc' }
    });
  },

  // Cancela a solicitação pendente do próprio usuário (ex.: plano escolhido por
  // engano), liberando-o para enviar uma nova solicitação.
  async cancelar(usuarioId) {
    const pendente = await prisma.solicitacaoRenovacao.findFirst({
      where: { usuarioId, status: 'PENDENTE' },
      orderBy: { criadoEm: 'desc' }
    });
    if (!pendente) throw httpError(404, 'Não há solicitação pendente para cancelar.');

    return prisma.solicitacaoRenovacao.update({
      where: { id: pendente.id },
      data: { status: 'CANCELADA', processadoEm: new Date() }
    });
  },

  // Lista as solicitações para o painel admin.
  async listar({ status } = {}) {
    const solicitacoes = await prisma.solicitacaoRenovacao.findMany({
      where: status ? { status } : {},
      orderBy: { criadoEm: 'desc' },
      take: 200
    });

    // A relação `usuario` foi removida do banco de negócio (as contas vivem no
    // auth-service): resolvemos cada conta manualmente.
    return Promise.all(
      solicitacoes.map(async (s) => {
        const usuario = await prisma.user.findUnique({ where: { id: s.usuarioId } });
        return {
          ...s,
          usuario: usuario
            ? { id: usuario.id, nome: usuario.nome, email: usuario.email, telefone: usuario.telefone, assinatura: usuario.assinatura }
            : null
        };
      })
    );
  },

  async aprovar(id, adminId) {
    const solicitacao = await prisma.solicitacaoRenovacao.findUnique({ where: { id } });
    if (!solicitacao) throw httpError(404, 'Solicitação não encontrada.');
    if (solicitacao.status !== 'PENDENTE') throw httpError(409, 'Solicitação já foi processada.');

    await confirmarPagamento({
      usuarioId: solicitacao.usuarioId,
      planoId: solicitacao.plano,
      provider: 'pix',
      metodoPagamento: 'pix',
      valorCentavos: Math.round(Number(solicitacao.valor) * 100)
    });

    return prisma.solicitacaoRenovacao.update({
      where: { id },
      data: {
        status: 'APROVADA',
        processadoPorId: adminId || null,
        processadoEm: new Date()
      }
    });
  },

  async rejeitar(id, adminId, motivo) {
    const solicitacao = await prisma.solicitacaoRenovacao.findUnique({ where: { id } });
    if (!solicitacao) throw httpError(404, 'Solicitação não encontrada.');
    if (solicitacao.status !== 'PENDENTE') throw httpError(409, 'Solicitação já foi processada.');

    return prisma.solicitacaoRenovacao.update({
      where: { id },
      data: {
        status: 'REJEITADA',
        motivoRejeicao: motivo || null,
        processadoPorId: adminId || null,
        processadoEm: new Date()
      }
    });
  }
};

export default renovacaoService;
