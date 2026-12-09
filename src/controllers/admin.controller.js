// src/controllers/admin.controller.js
//
// Painel do administrador (tipo = "ADMIN"). O admin:
//   - cria contas de colaborador;
//   - acompanha usuários e colaboradores;
//   - aprova/rejeita as solicitações de renovação via Pix.
//
// O admin é um usuário da tabela User (não existe tabela admin separada).

import prisma from '../services/prisma.service.js';
import { validatePasswordPolicy } from '../lib/password-policy.js';
import renovacaoService from '../services/renovacao.service.js';

function responderErro(res, error, contexto) {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (status >= 500) console.error(`❌ ${contexto}:`, error);
  res.status(status).json({ status, message: error?.message || 'Erro interno do servidor.' });
}

// Campos públicos de uma conta de colaborador. Necessário porque as contas
// vêm do auth-service já completas (não dá para usar `select` do Prisma) —
// aqui filtramos o que vai para o cliente, sem nunca expor o hash da senha.
function selecionarColaborador(conta) {
  if (!conta) return null;
  return {
    id: conta.id,
    nome: conta.nome,
    email: conta.email,
    telefone: conta.telefone,
    empresa: conta.empresa,
    tipo: conta.tipo,
    criadoEm: conta.criadoEm
  };
}

// POST /api/admin/colaboradores
export const criarColaborador = async (req, res) => {
  try {
    const { nome, email, senha, telefone, empresa } = req.body || {};

    if (!nome || !email || !senha) {
      return res.status(400).json({ status: 400, message: 'Nome, e-mail e senha são obrigatórios.' });
    }

    const erroSenha = validatePasswordPolicy(senha);
    if (erroSenha) return res.status(400).json({ status: 400, message: erroSenha });

    const existe = await prisma.user.findUnique({ where: { email } });
    if (existe) return res.status(400).json({ status: 400, message: 'E-mail já está em uso.' });

    const criado = await prisma.user.create({
      data: {
        nome,
        email,
        senha, // texto plano: o hash é feito pelo auth-service
        telefone: telefone || null,
        empresa: empresa || null,
        tipo: 'COLABORADOR',
        emailVerificado: true,
        // Sem troca obrigatória de senha no primeiro acesso: o colaborador
        // entra direto no painel e troca a senha quando quiser.
        mustChangePassword: false
      }
    });

    const colaborador = selecionarColaborador(criado);

    res.status(201).json({ status: 201, message: 'Colaborador criado com sucesso.', colaborador });
  } catch (error) {
    responderErro(res, error, 'Erro ao criar colaborador');
  }
};

// GET /api/admin/colaboradores
export const listarColaboradores = async (_req, res) => {
  try {
    const [colaboradores, usuarios] = await Promise.all([
      prisma.user.findMany({ where: { tipo: 'COLABORADOR' }, orderBy: { criadoEm: 'desc' } }),
      prisma.user.findMany({ where: { tipo: 'USUARIO' } })
    ]);

    // `clientesIndicados` era uma contagem de relação; com a relação removida do
    // banco de negócio, contamos os usuários por `colaboradorId` aqui mesmo.
    const porColaborador = usuarios.reduce((acc, u) => {
      if (u.colaboradorId) acc[u.colaboradorId] = (acc[u.colaboradorId] || 0) + 1;
      return acc;
    }, {});

    const resposta = colaboradores.map((c) => ({
      ...selecionarColaborador(c),
      _count: { clientesIndicados: porColaborador[c.id] || 0 }
    }));

    res.json({ status: 200, colaboradores: resposta });
  } catch (error) {
    responderErro(res, error, 'Erro ao listar colaboradores');
  }
};

// GET /api/admin/usuarios
export const listarUsuarios = async (_req, res) => {
  try {
    const usuarios = await prisma.user.findMany({
      where: { tipo: 'USUARIO' },
      orderBy: { criadoEm: 'desc' }
    });

    // A relação `colaborador` foi removida do banco de negócio: resolvemos a
    // conta do colaborador (id + nome) via auth-service quando houver vínculo.
    const resposta = await Promise.all(
      usuarios.map(async (u) => {
        const colaborador = u.colaboradorId
          ? await prisma.user.findUnique({ where: { id: u.colaboradorId } })
          : null;
        return {
          id: u.id,
          nome: u.nome,
          email: u.email,
          telefone: u.telefone,
          empresa: u.empresa,
          tipo: u.tipo,
          assinatura: u.assinatura,
          planoExpiraEm: u.planoExpiraEm,
          criadoEm: u.criadoEm,
          colaborador: colaborador ? { id: colaborador.id, nome: colaborador.nome } : null
        };
      })
    );

    res.json({ status: 200, usuarios: resposta });
  } catch (error) {
    responderErro(res, error, 'Erro ao listar usuários');
  }
};

// GET /api/admin/renovacoes?status=PENDENTE
export const listarRenovacoes = async (req, res) => {
  try {
    const status = req.query?.status ? String(req.query.status).toUpperCase() : undefined;
    const renovacoes = await renovacaoService.listar({ status });
    res.json({ status: 200, renovacoes });
  } catch (error) {
    responderErro(res, error, 'Erro ao listar solicitações de renovação');
  }
};

// POST /api/admin/renovacoes/:id/aprovar
export const aprovarRenovacao = async (req, res) => {
  try {
    const renovacao = await renovacaoService.aprovar(req.params.id, req.adminId);
    res.json({ status: 200, message: 'Renovação aprovada e plano ativado.', renovacao });
  } catch (error) {
    responderErro(res, error, 'Erro ao aprovar renovação');
  }
};

// POST /api/admin/renovacoes/:id/rejeitar  { motivo? }
export const rejeitarRenovacao = async (req, res) => {
  try {
    const renovacao = await renovacaoService.rejeitar(req.params.id, req.adminId, req.body?.motivo);
    res.json({ status: 200, message: 'Solicitação rejeitada.', renovacao });
  } catch (error) {
    responderErro(res, error, 'Erro ao rejeitar renovação');
  }
};

// GET /api/admin/resumo
// Contadores usados na visão geral do administrador.
export const resumo = async (_req, res) => {
  try {
    const [colaboradores, usuarios, renovacoesPendentes, saquesPendentes] = await Promise.all([
      prisma.user.count({ where: { tipo: 'COLABORADOR' } }),
      prisma.user.count({ where: { tipo: 'USUARIO' } }),
      prisma.solicitacaoRenovacao.count({ where: { status: 'PENDENTE' } }),
      prisma.saqueColaborador.count({ where: { status: { in: ['PENDENTE', 'PROCESSANDO'] } } })
    ]);

    res.json({
      status: 200,
      resumo: { colaboradores, usuarios, renovacoesPendentes, saquesPendentes }
    });
  } catch (error) {
    responderErro(res, error, 'Erro ao carregar o resumo');
  }
};

// GET /api/admin/saques?status=PENDENTE
export const listarSaques = async (req, res) => {
  try {
    const status = req.query?.status ? String(req.query.status).toUpperCase() : undefined;
    const saques = await prisma.saqueColaborador.findMany({
      where: status ? { status } : {},
      orderBy: { criadoEm: 'desc' },
      take: 200
    });

    // A relação `colaborador` foi removida do banco de negócio: resolvemos a
    // conta do colaborador via auth-service.
    const resposta = await Promise.all(
      saques.map(async (saque) => {
        const colaborador = saque.colaboradorId
          ? await prisma.user.findUnique({ where: { id: saque.colaboradorId } })
          : null;
        return {
          ...saque,
          colaborador: colaborador
            ? { id: colaborador.id, nome: colaborador.nome, email: colaborador.email, telefone: colaborador.telefone }
            : null
        };
      })
    );

    res.json({ status: 200, saques: resposta });
  } catch (error) {
    responderErro(res, error, 'Erro ao listar solicitações de saque');
  }
};

export default {
  criarColaborador,
  listarColaboradores,
  listarUsuarios,
  listarRenovacoes,
  aprovarRenovacao,
  rejeitarRenovacao,
  resumo,
  listarSaques
};
