import authService from '../services/auth.service.js';
import { setAuthCookie, clearAuthCookie } from '../lib/session.js';

export const register = async (req, res) => {
  try {
    const { nome, email, senha, colaboradorId } = req.body;
    
    // Validação básica de entrada
    if (!nome || !email || !senha) {
      console.log('⚠️ Tentativa de registro com dados incompletos:', { nome, email: !!email, senha: !!senha });
      return res.status(400).json({ status: 400, message: 'Por favor, preencha nome, email e senha.' });
    }

    const response = await authService.register({ nome, email, senha, colaboradorId });
    
    if (response.status >= 400) {
        console.log(`⚠️ Falha no registro para ${email}:`, response.message);
    }

    res.status(response.status).json(response);
  } catch (error) {
    console.error('Erro no controller de registro:', error);
    res.status(500).json({ status: 500, message: 'Erro interno do servidor ao processar registro' });
  }
};

export const login = async (req, res) => {
  try {
    console.log('🔐 Controller - Iniciando login para:', req.body.email);
    const { response, token } = await authService.login(req.body);
    console.log('🔐 Controller - Resposta do service:', { status: response.status, hasToken: !!token });

    if (token) {
      // Sessão em cookie HttpOnly (padrão DVON). O token NÃO é devolvido no
      // corpo da resposta, portanto nunca fica acessível ao JavaScript.
      setAuthCookie(res, token);
    }

    console.log('🔐 Controller - Enviando resposta:', response.status);
    res.status(response.status).json(response);
  } catch (error) {
    console.error('🚨 Erro no controller de login:', {
      message: error.message,
      stack: error.stack,
      body: req.body
    });
    res.status(500).json({
      status: 500,
      message: 'Erro interno do servidor durante o login'
    });
  }
};

export const logout = async (_, res) => {
  clearAuthCookie(res);
  res.json({ status: 200, message: 'Logout efetuado com sucesso' });
};

// Retorna o usuário autenticado a partir da sessão (cookie HttpOnly).
// Usa `verificaSessao` na rota, então funciona mesmo com senha pendente.
export const me = async (req, res) => {
  res.json({ usuario: req.user || null });
};

export const changePassword = async (req, res) => {
  const response = await authService.changePassword(req, req.body);
  res.status(response.status).json(response);
};

export const forgotPassword = async (req, res) => {
  const response = await authService.forgotPassword(req.body.email);
  res.status(response.status).json(response);
};

export const resetPassword = async (req, res) => {
  const response = await authService.resetPassword(req.body);
  res.status(response.status).json(response);
};

export const checkStatus = async (req, res) => {
  const response = await authService.checkStatus(req);
  res.status(response.status).json(response);
};
