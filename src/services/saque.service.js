// src/services/saque.service.js
//
// Saldo e pedidos de saque do colaborador (revenda).
//
// O saldo disponível é a comissão mensal recorrente gerada pelos clientes
// ativos MENOS o total já solicitado em saques (pendentes ou já processados).
// A comissão por cliente é calculada em colaborador.service.js.

import prisma from './prisma.service.js';
import {
  listarClientesComAssinatura,
  calcularComissaoAssinatura
} from './colaborador.service.js';

// Valor mínimo para solicitar um saque.
const VALOR_MINIMO_SAQUE = 40.0;

// Status que representam saque já solicitado (consonem saldo).
const STATUS_SAQUE_COMPROMETIDO = ['PENDENTE', 'PROCESSANDO', 'APROVADO', 'CONCLUIDO'];

const formatarReal = (valor) =>
  Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

class SaqueService {
  // Comissão mensal recorrente gerada pelos clientes ativos do colaborador.
  async calcularComissaoMensal(colaboradorId) {
    const clientes = await listarClientesComAssinatura(colaboradorId);
    return clientes.reduce(
      (total, cliente) => total + calcularComissaoAssinatura(cliente.assinaturas[0]),
      0
    );
  }

  // Total já comprometido em saques (pendentes + processados).
  async totalSaquesComprometidos(colaboradorId) {
    const agregado = await prisma.saqueColaborador.aggregate({
      where: { colaboradorId, status: { in: STATUS_SAQUE_COMPROMETIDO } },
      _sum: { valor: true }
    });
    return agregado._sum.valor || 0;
  }

  // Saldo disponível para saque (nunca negativo).
  async calcularSaldoColaborador(colaboradorId) {
    const [comissaoMensal, totalSaques] = await Promise.all([
      this.calcularComissaoMensal(colaboradorId),
      this.totalSaquesComprometidos(colaboradorId)
    ]);
    return Math.max(0, comissaoMensal - totalSaques);
  }

  // Resumo dos saques: já recebido, pendente e quantidade.
  async obterResumoSaques(colaboradorId) {
    const [sacado, pendente, quantidade] = await Promise.all([
      prisma.saqueColaborador.aggregate({
        where: { colaboradorId, status: { in: ['APROVADO', 'CONCLUIDO'] } },
        _sum: { valor: true }
      }),
      prisma.saqueColaborador.aggregate({
        where: { colaboradorId, status: { in: ['PENDENTE', 'PROCESSANDO'] } },
        _sum: { valor: true }
      }),
      prisma.saqueColaborador.count({ where: { colaboradorId } })
    ]);

    return {
      totalSacado: sacado._sum.valor || 0,
      totalPendente: pendente._sum.valor || 0,
      quantidadeSaques: quantidade
    };
  }

  // Histórico de saques do colaborador, mais recentes primeiro.
  async listarSaques(colaboradorId, limite = 10, offset = 0) {
    const saques = await prisma.saqueColaborador.findMany({
      where: { colaboradorId },
      orderBy: { criadoEm: 'desc' },
      take: limite,
      skip: offset,
      select: { id: true, valor: true, status: true, criadoEm: true }
    });
    return saques;
  }

  // Cria a solicitação de saque validando valor mínimo e saldo.
  async criarSolicitacaoSaque(colaboradorId, valor, chavePix, observacoes = null) {
    const numero = Number(valor);
    if (!Number.isFinite(numero) || numero <= 0) {
      throw new Error('Informe um valor de saque válido.');
    }
    if (numero < VALOR_MINIMO_SAQUE) {
      throw new Error(`O valor mínimo para saque é ${formatarReal(VALOR_MINIMO_SAQUE)}.`);
    }

    const saldoDisponivel = await this.calcularSaldoColaborador(colaboradorId);
    if (numero > saldoDisponivel) {
      throw new Error('Saldo insuficiente para realizar o saque.');
    }

    return prisma.saqueColaborador.create({
      data: {
        colaboradorId,
        valor: numero,
        chavePix: chavePix || null,
        observacoes: observacoes || null,
        status: 'PENDENTE'
      }
    });
  }

  // Cancela um saque pendente do próprio colaborador.
  async cancelarSaque(saqueId, colaboradorId) {
    const saque = await prisma.saqueColaborador.findFirst({
      where: { id: saqueId, colaboradorId, status: 'PENDENTE' }
    });

    if (!saque) {
      throw new Error('Saque não encontrado ou não pode ser cancelado.');
    }

    return prisma.saqueColaborador.update({
      where: { id: saqueId },
      data: {
        status: 'REJEITADO',
        observacoes: 'Cancelado pelo colaborador',
        dataProcessamento: new Date()
      }
    });
  }

  // Payload completo da tela de financeiro do colaborador.
  async obterDadosPaginaSaque(colaboradorId) {
    const [saldoDisponivel, resumoSaques, saquesRecentes, clientes] = await Promise.all([
      this.calcularSaldoColaborador(colaboradorId),
      this.obterResumoSaques(colaboradorId),
      this.listarSaques(colaboradorId, 10),
      listarClientesComAssinatura(colaboradorId)
    ]);

    const clientesPagos = clientes.filter(
      (cliente) => calcularComissaoAssinatura(cliente.assinaturas[0]) > 0
    ).length;

    return {
      saldo: {
        disponivel: saldoDisponivel,
        bloqueado: resumoSaques.totalPendente,
        valorMinimo: VALOR_MINIMO_SAQUE
      },
      resumoSaques,
      saquesRecentes,
      estatisticasClientes: {
        total: clientes.length,
        pagos: clientesPagos,
        gratuitos: clientes.length - clientesPagos
      }
    };
  }
}

export default new SaqueService();
