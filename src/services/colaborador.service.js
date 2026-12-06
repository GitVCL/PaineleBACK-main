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
import { getPlano } from '../config/planos.js';

// Percentual de comissão de revenda sobre o plano do cliente.
export const PERCENTUAL_COMISSAO = 0.5;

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
export async function listarClientesComAssinatura(colaboradorId) {
  return prisma.user.findMany({
    where: { colaboradorId },
    orderBy: { criadoEm: 'desc' },
    include: {
      assinaturas: {
        where: { status: 'ATIVA' },
        orderBy: { criadoEm: 'desc' },
        take: 1
      }
    }
  });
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

    return clientes.map((cliente) => {
      const assinaturaAtiva = cliente.assinaturas[0] || null;
      const ativo = calcularComissaoAssinatura(assinaturaAtiva) > 0;
      return {
        id: cliente.id,
        nome: cliente.nome,
        email: cliente.email,
        telefone: cliente.telefone,
        plano: assinaturaAtiva?.plano || null,
        status: ativo ? 'ativo' : 'inativo',
        dataRegistro: cliente.criadoEm,
        proximoVencimento: cliente.proximoVencimento
      };
    });
  }
};

export default colaboradorService;
