// src/routes/admin.routes.js
//
// Rotas do painel administrador. Todas exigem sessão de um usuário com
// tipo = "ADMIN" (verificaAdminUser).

import express from 'express';
import verificaAdminUser from '../middlewares/verificaAdminUser.js';
import {
  criarColaborador,
  listarColaboradores,
  listarUsuarios,
  listarRenovacoes,
  aprovarRenovacao,
  rejeitarRenovacao,
  resumo,
  listarSaques
} from '../controllers/admin.controller.js';

const router = express.Router();

router.use(verificaAdminUser);

// Visão geral (contadores do painel).
router.get('/resumo', resumo);

// Colaboradores: o admin cria e lista.
router.get('/colaboradores', listarColaboradores);
router.post('/colaboradores', criarColaborador);

// Usuários (clientes finais).
router.get('/usuarios', listarUsuarios);

// Solicitações de renovação via Pix.
router.get('/renovacoes', listarRenovacoes);
router.post('/renovacoes/:id/aprovar', aprovarRenovacao);
router.post('/renovacoes/:id/rejeitar', rejeitarRenovacao);

// Solicitações de saque de comissão dos colaboradores.
router.get('/saques', listarSaques);

export default router;
