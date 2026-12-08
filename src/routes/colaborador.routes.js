import express from 'express';
import { obterMetricas, obterClientes, criarCliente } from '../controllers/colaborador.controller.js';
import verificaColaborador from '../middlewares/verificaColaborador.js';

const router = express.Router();

// Todas as rotas são exclusivas do colaborador (autenticado + tipo COLABORADOR).
router.use(verificaColaborador);

// GET /api/colaborador/metricas -> indicadores da carteira
router.get('/metricas', obterMetricas);

// GET /api/colaborador/clientes -> clientes indicados (carteira)
router.get('/clientes', obterClientes);

// POST /api/colaborador/clientes -> cria uma conta de usuário (cliente)
router.post('/clientes', criarCliente);

export default router;
