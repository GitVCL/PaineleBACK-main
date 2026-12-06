import saqueService from '../services/saque.service.js';

// Financeiro do colaborador (revenda). Todas as rotas passam por
// verificaColaborador, que valida a sessão e garante `req.colaboradorId`.

// GET /api/saque/pagina
export const obterDadosPaginaSaque = async (req, res) => {
  try {
    const dados = await saqueService.obterDadosPaginaSaque(req.colaboradorId);
    res.json(dados);
  } catch (error) {
    console.error('Erro ao carregar a página de saque:', error);
    res.status(500).json({
      status: 500,
      message: 'Não foi possível carregar os dados de saque.'
    });
  }
};

// POST /api/saque/solicitar  { valor, chavePix, observacoes }
export const solicitarSaque = async (req, res) => {
  try {
    const { valor, chavePix, observacoes } = req.body || {};
    const saque = await saqueService.criarSolicitacaoSaque(
      req.colaboradorId,
      valor,
      chavePix,
      observacoes
    );
    res.status(201).json({
      status: 201,
      message: 'Solicitação de saque enviada com sucesso.',
      saque
    });
  } catch (error) {
    console.error('Erro ao solicitar saque:', error);
    res.status(400).json({
      status: 400,
      message: error.message || 'Não foi possível solicitar o saque.'
    });
  }
};

// DELETE /api/saque/:saqueId
export const cancelarSaque = async (req, res) => {
  try {
    const saque = await saqueService.cancelarSaque(req.params.saqueId, req.colaboradorId);
    res.json({ status: 200, message: 'Saque cancelado com sucesso.', saque });
  } catch (error) {
    console.error('Erro ao cancelar saque:', error);
    res.status(400).json({
      status: 400,
      message: error.message || 'Não foi possível cancelar o saque.'
    });
  }
};

export default { obterDadosPaginaSaque, solicitarSaque, cancelarSaque };
