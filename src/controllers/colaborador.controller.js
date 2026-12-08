import colaboradorService from '../services/colaborador.service.js';

// Área do colaborador (revenda). Todas as rotas passam por verificaColaborador,
// que valida a sessão e garante `req.colaboradorId`.

export const obterMetricas = async (req, res) => {
  try {
    const metricas = await colaboradorService.calcularMetricas(req.colaboradorId);
    res.json(metricas);
  } catch (error) {
    console.error('Erro ao obter métricas do colaborador:', error);
    res.status(500).json({ status: 500, message: 'Erro ao carregar as métricas.' });
  }
};

export const obterClientes = async (req, res) => {
  try {
    const clientes = await colaboradorService.obterClientes(req.colaboradorId);
    res.json(clientes);
  } catch (error) {
    console.error('Erro ao obter clientes do colaborador:', error);
    res.status(500).json({ status: 500, message: 'Erro ao carregar os clientes.' });
  }
};

// Cria uma conta de usuário vinculada a este colaborador.
export const criarCliente = async (req, res) => {
  try {
    const cliente = await colaboradorService.criarCliente(req.colaboradorId, req.body || {});
    res.status(201).json({ status: 201, message: 'Usuário criado com sucesso.', cliente });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    if (status >= 500) console.error('Erro ao criar cliente:', error);
    res.status(status).json({ status, message: error?.message || 'Erro interno do servidor.' });
  }
};

export default { obterMetricas, obterClientes, criarCliente };
