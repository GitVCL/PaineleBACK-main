import verificaToken from './verificaToken.js';

// Middleware das rotas administrativas (painel admin).
//
// O admin é um usuário da tabela User com tipo = "ADMIN" e faz login pelo
// fluxo normal (/api/auth/login), portanto a sessão é validada por
// `verificaToken` (cookie HttpOnly `cut_session`). Este middleware apenas
// reafirma o papel e expõe `req.adminId` para os controllers.
const verificaAdminUser = (req, res, next) => {
  verificaToken(req, res, () => {
    if (req.user?.tipo !== 'ADMIN') {
      return res.status(403).json({
        status: 403,
        message: 'Acesso negado. Esta área é exclusiva do administrador.'
      });
    }

    req.adminId = req.user.id;
    return next();
  });
};

export default verificaAdminUser;
