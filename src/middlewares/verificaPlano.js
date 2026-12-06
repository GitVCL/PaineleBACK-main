// src/middlewares/verificaPlano.js
//
// Guardas por plano. Somente o plano PRO restringe o acesso a múltiplos
// funcionários/comissões; o PREMIUM libera tudo. Assinatura expirada => bloqueio.

import { temAcessoFuncionarios } from '../config/planos.js';
import { obterStatus } from '../services/assinatura.service.js';

async function carregarStatus(req) {
  const usuarioId = req.usuarioId || req.user?.id;
  if (!usuarioId) return null;

  const status = await obterStatus(usuarioId);
  req.plano = {
    tipo: status.plano,
    nome: status.planoNome,
    situacao: status.situacao,
    ativo: status.ativa,
    expiraEm: status.expiraEm,
    temAcessoFuncionarios: status.temFuncionarios,
    temAcessoComissoes: status.temComissoes
  };
  return status;
}

// Bloqueia usuários com plano expirado.
const verificaPlanoExpirado = async (req, res, next) => {
  try {
    const status = await carregarStatus(req);
    if (!status) {
      return res.status(401).json({ status: 401, message: 'Não autenticado.' });
    }
    if (!status.ativa) {
      return res.status(403).json({
        status: 403,
        message: 'Sua assinatura expirou. Renove para continuar.',
        expired: true,
        plano: req.plano
      });
    }
    return next();
  } catch (error) {
    console.error('❌ verificaPlanoExpirado:', error);
    return res.status(500).json({ status: 500, message: 'Erro ao verificar plano.' });
  }
};

// Bloqueia o acesso à categoria "funcionários" quando o plano não permite.
const verificaAcessoFuncionarios = async (req, res, next) => {
  try {
    const status = await carregarStatus(req);
    if (!status) {
      return res.status(401).json({ status: 401, message: 'Não autenticado.' });
    }
    if (!status.ativa) {
      return res.status(403).json({
        status: 403,
        message: 'Sua assinatura expirou. Renove para continuar.',
        expired: true
      });
    }
    if (!temAcessoFuncionarios(status.plano)) {
      return res.status(403).json({
        status: 403,
        message: 'O gerenciamento de múltiplos funcionários é exclusivo do plano PREMIUM.',
        upgrade: true
      });
    }
    return next();
  } catch (error) {
    console.error('❌ verificaAcessoFuncionarios:', error);
    return res.status(500).json({ status: 500, message: 'Erro ao verificar plano.' });
  }
};

// Não bloqueia: apenas anexa informações do plano ao request.
const adicionarInfoPlano = async (req, res, next) => {
  try {
    await carregarStatus(req);
  } catch (error) {
    console.error('❌ adicionarInfoPlano:', error);
  }
  return next();
};

export {
  verificaPlanoExpirado,
  verificaAcessoFuncionarios,
  adicionarInfoPlano
};

export default verificaPlanoExpirado;
