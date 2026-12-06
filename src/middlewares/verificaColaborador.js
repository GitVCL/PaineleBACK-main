import verificaToken from './verificaToken.js';

// Middleware das rotas de colaborador (revenda).
//
// O colaborador é um usuário da tabela User com tipo = "COLABORADOR" e faz
// login pelo fluxo normal (/api/auth/login), portanto a sessão é validada por
// `verificaToken` (cookie HttpOnly `cut_session`). Este middleware apenas
// reafirma o papel e expõe `req.colaboradorId` para os controllers.
//
// Depois de verificaToken, `req.user.id` é o id do próprio colaborador
// (tipo COLABORADOR não é funcionário), então colaboradorId = req.user.id.
const verificaColaborador = (req, res, next) => {
  verificaToken(req, res, () => {
    if (req.user?.tipo !== 'COLABORADOR') {
      return res.status(403).json({
        status: 403,
        message: 'Acesso negado. Esta área é exclusiva de colaboradores.'
      });
    }

    req.colaboradorId = req.user.id;
    return next();
  });
};

export default verificaColaborador;
