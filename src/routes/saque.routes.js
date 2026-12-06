import express from 'express';
import {
  obterDadosPaginaSaque,
  solicitarSaque,
  cancelarSaque
} from '../controllers/saque.controller.js';
import verificaColaborador from '../middlewares/verificaColaborador.js';

const router = express.Router();

// Financeiro do colaborador: autenticado + tipo COLABORADOR.
router.use(verificaColaborador);

// GET /api/saque/pagina -> saldo, resumo e histórico
router.get('/pagina', obterDadosPaginaSaque);

// POST /api/saque/solicitar -> cria pedido de saque
router.post('/solicitar', solicitarSaque);

// DELETE /api/saque/:saqueId -> cancela pedido pendente
router.delete('/:saqueId', cancelarSaque);

export default router;
