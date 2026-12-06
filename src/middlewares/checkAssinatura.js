// src/middlewares/checkAssinatura.js
//
// Guardas de assinatura. O estado é lido da camada comercial
// (`services/assinatura.service.js`), que espelha o resultado dos gateways.
//
// Regra: assinatura expirada/ bloqueada => BLOQUEIO TOTAL (a conta só volta com
// renovação).

import { obterStatus } from '../services/assinatura.service.js';

// Carrega o status no request (req.assinatura) e devolve o objeto completo.
async function carregarAssinatura(req) {
  const usuarioId = req.usuarioId || req.user?.id;
  if (!usuarioId) return null;

  const status = await obterStatus(usuarioId);
  req.assinatura = {
    plano: status.plano,
    planoNome: status.planoNome,
    situacao: status.situacao,
    ativa: status.ativa,
    expiraEm: status.expiraEm,
    temFuncionarios: status.temFuncionarios,
    temComissoes: status.temComissoes
  };
  return status;
}

// Bloqueia totalmente quando a assinatura não está ativa.
const checkAssinatura = async (req, res, next) => {
  try {
    const status = await carregarAssinatura(req);
    if (!status) {
      return res.status(401).json({ status: 401, message: 'Não autenticado.' });
    }
    if (!status.ativa) {
      return res.status(403).json({
        status: 403,
        message: 'Sua assinatura expirou. Renove para continuar usando o Painelé.',
        expired: true,
        assinatura: req.assinatura
      });
    }
    return next();
  } catch (error) {
    console.error('❌ checkAssinatura:', error);
    return res.status(500).json({ status: 500, message: 'Erro ao verificar assinatura.' });
  }
};

// Não bloqueia: apenas anexa o status (telas de aviso / renovação).
const checkAssinaturaFlexivel = async (req, res, next) => {
  try {
    await carregarAssinatura(req);
  } catch (error) {
    console.error('❌ checkAssinaturaFlexivel:', error);
  }
  return next();
};

// Exige plano PREMIUM ativo.
const requireAssinaturaPremium = async (req, res, next) => {
  try {
    const status = await carregarAssinatura(req);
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
    if (status.plano !== 'PREMIUM') {
      return res.status(403).json({
        status: 403,
        message: 'Recurso exclusivo do plano PREMIUM.',
        upgrade: true
      });
    }
    return next();
  } catch (error) {
    console.error('❌ requireAssinaturaPremium:', error);
    return res.status(500).json({ status: 500, message: 'Erro ao verificar assinatura.' });
  }
};

export {
  checkAssinatura,
  checkAssinaturaFlexivel,
  requireAssinaturaPremium
};
