// src/services/colaborador.service.js
//
// Camada de dados da área do colaborador (revenda).
//
// O colaborador é um usuário da tabela User com tipo = "COLABORADOR" e seus
// clientes são outros usuários ligados a ele por `User.colaboradorId`.
//
// A comissão de revenda é um percentual do valor mensal do plano pago pelo
// cliente; o preço vem da fonte única de verdade em src/config/planos.js.

import prisma from './prisma.service.js';
import { getPlano, planoEfetivo } from '../config/planos.js';
import { validatePasswordPolicy } from '../lib/password-policy.js';

// Percentual de comissão de revenda sobre o plano do cliente.
export const PERCENTUAL_COMISSAO = 0.5;

// Dias de acesso gratuito concedidos a cada conta criada pelo colaborador.
// Durante o trial o usuário tem o plano PREMIUM completo (inclusive página de
// funcionários), mas SEM gerar comissão — a comissão só passa a contar quando
// ele assina um plano pago (a carteira lê apenas assinaturas ATIVA pagas).
export const DIAS_TRIAL = 30;

// Valor mensal do plano (0 para gratuito/desconhecido => não gera comissão).
export function valorDoPlano(plano) {
  return getPlano(plano)?.preco ?? 0;
}

// Comissão mensal gerada por uma assinatura.
export function calcularComissaoAssinatura(assinatura) {
  return valorDoPlano(assinatura?.plano) * PERCENTUAL_COMISSAO;
}

// Clientes indicados pelo colaborador, cada um com sua assinatura ATIVA mais
// recente (take: 1). Compartilhado entre a carteira e o módulo de saque.
//
// A relação `assinaturas` foi removida do banco de negócio (as contas vivem no
// auth-service); resolvemos as assinaturas deste banco manualmente.
export async function listarClientesComAssinatura(colaboradorId) {
  const clientes = await prisma.user.findMany({
    where: { colaboradorId },
    orderBy: { criadoEm: 'desc' }
  });

  await Promise.all(
    clientes.map(async (cliente) => {
      cliente.assinaturas = await prisma.assinatura.findMany({
        where: { usuarioId: cliente.id, status: 'ATIVA' },
        orderBy: { criadoEm: 'desc' },
        take: 1
      });
    })
  );

  return clientes;
}

const colaboradorService = {
  // Indicadores da carteira (cards do painel do colaborador).
  async calcularMetricas(colaboradorId) {
    const clientes = await listarClientesComAssinatura(colaboradorId);

    let clientesAtivos = 0;
    let valorMensalAtual = 0;

    for (const cliente of clientes) {
      const comissao = calcularComissaoAssinatura(cliente.assinaturas[0]);
      if (comissao <= 0) continue;
      clientesAtivos += 1;
      valorMensalAtual += comissao;
    }

    return {
      totalClientes: clientes.length,
      clientesAtivos,
      valorMensalAtual,
      // Sem histórico de pagamentos aqui: a comissão recorrente atual é a
      // melhor aproximação do total faturado exibido no painel.
      valorTotalFaturado: valorMensalAtual
    };
  },

  // Carteira de clientes no formato exibido no frontend.
  async obterClientes(colaboradorId) {
    const clientes = await listarClientesComAssinatura(colaboradorId);
    const agora = Date.now();

    return clientes.map((cliente) => {
      const assinaturaAtiva = cliente.assinaturas[0] || null;
      const ativo = calcularComissaoAssinatura(assinaturaAtiva) > 0;

      // Trial vigente: conta ainda sem assinatura paga, mas com plano concedido
      // (ex.: os 30 dias grátis) e validade no futuro.
      const planoConcedido = planoEfetivo(cliente.assinatura)?.nome || null;
      const emTrial =
        !ativo &&
        Boolean(planoConcedido) &&
        Boolean(cliente.planoExpiraEm) &&
        new Date(cliente.planoExpiraEm).getTime() > agora;

      return {
        id: cliente.id,
        nome: cliente.nome,
        email: cliente.email,
        telefone: cliente.telefone,
        plano: assinaturaAtiva?.plano || (emTrial ? planoConcedido : null),
        status: ativo ? 'ativo' : emTrial ? 'gratuito' : 'inativo',
        dataRegistro: cliente.criadoEm,
        proximoVencimento: cliente.proximoVencimento
      };
    });
  },

  // Cria uma conta de usuário (cliente) vinculada a este colaborador.
  //
  // A conta nasce com 30 dias de acesso gratuito ao plano PREMIUM (trial): o
  // usuário já entra no sistema completo, sem passar pela tela de assinatura.
  // Encerrado o trial, ele precisa solicitar um plano. O usuário troca a senha
  // provisória no primeiro acesso (padrão DVON).
  //
  // Obs.: o trial NÃO cria registro de Assinatura (paga), então não gera
  // comissão para o colaborador — a comissão só passa a valer após um
  // pagamento aprovado.
  async criarCliente(colaboradorId, { nome, email, senha, telefone, empresa } = {}) {
    function falha(status, message) {
      const erro = new Error(message);
      erro.status = status;
      return erro;
    }

    if (!nome || !email || !senha) {
      throw falha(400, 'Nome, e-mail e senha são obrigatórios.');
    }

    const erroSenha = validatePasswordPolicy(senha);
    if (erroSenha) throw falha(400, erroSenha);

    const existe = await prisma.user.findUnique({ where: { email } });
    if (existe) throw falha(400, 'E-mail já está em uso.');

    const agora = new Date();
    const fimTrial = new Date(agora.getTime() + DIAS_TRIAL * 24 * 60 * 60 * 1000);

    const criado = await prisma.user.create({
      data: {
        nome,
        email,
        senha, // texto plano: o hash é feito pelo auth-service
        telefone: telefone || null,
        empresa: empresa || null,
        tipo: 'USUARIO',
        colaboradorId,
        emailVerificado: true,
        mustChangePassword: true,
        // Trial de 30 dias com acesso PREMIUM (não pago => sem comissão).
        assinatura: 'premium',
        statusPagamento: 'TESTE',
        assinaturaPaga: false,
        planoExpiraEm: fimTrial,
        proximoVencimento: fimTrial
      }
    });

    return {
      id: criado.id,
      nome: criado.nome,
      email: criado.email,
      telefone: criado.telefone,
      empresa: criado.empresa,
      criadoEm: criado.criadoEm
    };
  }
};

export default colaboradorService;
