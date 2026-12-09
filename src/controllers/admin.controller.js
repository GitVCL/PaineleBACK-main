// src/controllers/admin.controller.js
//
// Painel do administrador (tipo = "ADMIN"). O admin:
//   - cria contas de colaborador;
//   - acompanha usuários e colaboradores;
//   - aprova/rejeita as solicitações de renovação via Pix.
//
// O admin é um usuário da tabela User (não existe tabela admin separada).

import prisma from '../services/prisma.service.js';
import { hashPassword } from '../lib/password.js';
import { validatePasswordPolicy } from '../lib/password-policy.js';
import renovacaoService from '../services/renovacao.service.js';

function responderErro(res, error, contexto) {
  const status = Number.isInteger(error?.status) ? error.status : 500;
  if (status >= 500) console.error(`❌ ${contexto}:`, error);
  res.status(status).json({ status, message: error?.message || 'Erro interno do servidor.' });
}

const selecaoColaborador = {
  id: true,
  nome: true,
  email: true,
  telefone: true,
  empresa: true,
  tipo: true,
  criadoEm: true
};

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

    const colaborador = await prisma.user.create({
      data: {
        nome,
        email,
        senha: await hashPassword(senha),
        telefone: telefone || null,
        empresa: empresa || null,
        tipo: 'COLABORADOR',
        emailVerificado: true,
        // Sem troca obrigatória de senha no primeiro acesso: o colaborador
        // entra direto no painel e troca a senha quando quiser.
        mustChangePassword: false
      },
      select: selecaoColaborador
    });

    res.status(201).json({ status: 201, message: 'Colaborador criado com sucesso.', colaborador });
  } catch (error) {
    responderErro(res, error, 'Erro ao criar colaborador');
  }
};

// GET /api/admin/colaboradores
export const listarColaboradores = async (_req, res) => {
  try {
    const colaboradores = await prisma.user.findMany({
      where: { tipo: 'COLABORADOR' },
      select: {
        ...selecaoColaborador,
        _count: { select: { clientesIndicados: true } }
      },
      orderBy: { criadoEm: 'desc' }
    });

    res.json({ status: 200, colaboradores });
  } catch (error) {
    responderErro(res, error, 'Erro ao listar colaboradores');
  }
};

// GET /api/admin/usuarios
export const listarUsuarios = async (_req, res) => {
  try {
    const usuarios = await prisma.user.findMany({
      where: { tipo: 'USUARIO' },
      select: {
        id: true,
        nome: true,
        email: true,
        telefone: true,
        empresa: true,
        tipo: true,
        assinatura: true,
        planoExpiraEm: true,
        criadoEm: true,
        colaborador: { select: { id: true, nome: true } }
      },
      orderBy: { criadoEm: 'desc' }
    });

    res.json({ status: 200, usuarios });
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
      take: 200,
      include: {
        colaborador: { select: { id: true, nome: true, email: true, telefone: true } }
      }
    });

    res.json({ status: 200, saques });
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
