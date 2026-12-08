import renovacaoService from '../services/renovacao.service.js';

// Rotas do usuário para o fluxo manual de assinatura via Pix.

// POST /api/assinaturas/solicitar  { planoId: 'PRO'|'PREMIUM', observacoes? }
export const solicitarRenovacao = async (req, res) => {
  try {
    const renovacao = await renovacaoService.solicitar(req.usuarioId, req.body || {});
    res.status(201).json({
      status: 201,
      message: 'Solicitação enviada. Aguarde a aprovação do administrador.',
      renovacao
    });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    if (status >= 500) console.error('Erro ao solicitar renovação:', error);
    res.status(status).json({ status, message: error?.message || 'Erro interno do servidor.' });
  }
};

// GET /api/assinaturas/minha-solicitacao
export const minhaRenovacao = async (req, res) => {
  try {
    const renovacao = await renovacaoService.minha(req.usuarioId);
    res.json({ status: 200, renovacao });
  } catch (error) {
    console.error('Erro ao obter solicitação do usuário:', error);
    res.status(500).json({ status: 500, message: 'Erro interno do servidor.' });
  }
};

// POST /api/assinaturas/solicitar/cancelar
// Cancela a solicitação pendente do próprio usuário para permitir refazê-la.
export const cancelarRenovacao = async (req, res) => {
  try {
    const renovacao = await renovacaoService.cancelar(req.usuarioId);
    res.json({
      status: 200,
      message: 'Solicitação cancelada. Você pode escolher um plano novamente.',
      renovacao
    });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    if (status >= 500) console.error('Erro ao cancelar solicitação:', error);
    res.status(status).json({ status, message: error?.message || 'Erro interno do servidor.' });
  }
};

export default { solicitarRenovacao, minhaRenovacao, cancelarRenovacao };
