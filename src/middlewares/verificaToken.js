import jwt from 'jsonwebtoken';
import prisma from '../services/prisma.service.js';
import { getSessionToken } from '../lib/session.js';

// Factory que permite gerar um verificador que NÃO bloqueia contas com
// assinatura expirada/bloqueada. Usado nas rotas de assinatura/renovação, para
// que a tela de renovação continue acessível. O comportamento padrão
// (bloquearInadimplente = true) permanece idêntico ao anterior.
const criarVerificaToken = ({ bloquearInadimplente = true, exigirTrocaSenha = true } = {}) => {
const verificaToken = async (req, res, next) => {
  // Busca o token no cookie HttpOnly (padrão DVON) ou no header Authorization
  const token = getSessionToken(req);

  if (!token) {
    console.log('❌ Token ausente');
    return res.status(401).json({ message: 'Token de autenticação não encontrado' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    console.log('✅ Token decodificado:', decoded);

    // Verificar se é um funcionário (token contém funcionarioId)
    if (decoded.funcionarioId && decoded.tipo === 'FUNCIONARIO') {
      console.log('🔍 Identificado como funcionário, buscando dados...');
      
      // Buscar dados do funcionário
      const funcionario = await prisma.funcionario.findUnique({
        where: { id: decoded.funcionarioId },
        include: {
          usuario: {
            select: {
              id: true,
              nome: true,
              email: true,
              assinatura: true,
              statusPagamento: true,
              planoExpiraEm: true
            }
          }
        }
      });

      if (!funcionario) {
        console.log('❌ Funcionário não encontrado');
        return res.status(401).json({ message: 'Token inválido - funcionário não encontrado' });
      }

      // Verificar se o usuário principal ainda existe e tem assinatura ativa
      if (!funcionario.usuario) {
        console.log('❌ Usuário principal do funcionário não encontrado');
        return res.status(401).json({ message: 'Conta principal não encontrada' });
      }

      // REMOVIDO: Verificações de assinatura e pagamento para funcionários
      
      // Configurar dados do funcionário no request
      req.user = {
        id: funcionario.id,
        nome: funcionario.nome,
        email: funcionario.email,
        tipo: 'FUNCIONARIO',
        assinatura: 'eterna', // Override
        statusPagamento: 'PAGO', // Override
        planoExpiraEm: null, // Override
        usuarioPrincipalId: funcionario.usuarioId
      };
      
      req.funcionario = funcionario;
      req.funcionarioId = funcionario.id;
      req.usuarioId = funcionario.usuarioId;
      
      console.log('✅ Funcionário autenticado:', {
        funcionarioId: funcionario.id,
        nome: funcionario.nome,
        usuarioPrincipalId: funcionario.usuarioId
      });
      
      return next();
    }

    // Formato novo: token sempre contém usuarioId
    const usuarioId = decoded.usuarioId || decoded.id;
    
    if (!usuarioId) {
      return res.status(401).json({ message: 'Token inválido: usuarioId ausente' });
    }

    // Primeiro, tentar encontrar na tabela User
    let usuario = await prisma.user.findUnique({
      where: { id: usuarioId },
      select: {
        id: true,
        nome: true,
        email: true,
        tipo: true,
        assinatura: true,
        statusPagamento: true,
        planoExpiraEm: true,
        mustChangePassword: true
      }
    });

    if (usuario) {
      // Verificar se o token foi gerado para um funcionário específico
      // Isso é determinado pela presença de funcionarioId no token
      if (decoded.funcionarioId) {
        // Token de funcionário - buscar dados do funcionário
        const funcionario = await prisma.funcionario.findUnique({
          where: { id: decoded.funcionarioId },
          select: {
            id: true,
            nome: true,
            email: true,
            ativo: true,
            permissoes: true,
            usuarioId: true,
            usuario: {
              select: {
                id: true,
                nome: true,
                assinatura: true,
                planoExpiraEm: true
              }
            }
          }
        });

        if (!funcionario || !funcionario.ativo) {
          return res.status(403).json({ 
            message: 'Funcionário inativo ou não encontrado.',
            inactive: true 
          });
        }

        // Definir dados do funcionário
        req.user = {
          id: funcionario.id,
          nome: funcionario.nome,
          email: funcionario.email,
          tipo: 'FUNCIONARIO',
          assinatura: funcionario.usuario.assinatura,
          planoExpiraEm: funcionario.usuario.planoExpiraEm,
          usuarioPrincipalId: funcionario.usuarioId,
          permissoes: funcionario.permissoes || []
        };
        req.funcionario = req.user;
        req.funcionarioId = funcionario.id;
        req.usuarioId = funcionario.usuarioId; // ID do usuário principal
      } else {
        // Token de usuário principal - verificar status da assinatura
        if (bloquearInadimplente && (usuario.assinatura === 'bloqueado' || usuario.statusPagamento === 'BLOQUEADO')) {
          return res.status(403).json({ 
            message: 'Conta bloqueada permanentemente. Entre em contato com o suporte.',
            blocked: true 
          });
        }

        if (bloquearInadimplente && (usuario.assinatura === 'inativa' || usuario.statusPagamento === 'INATIVO')) {
          return res.status(403).json({ 
            message: 'Entre em contato com suporte, sua assinatura expirou.',
            expired: true 
          });
        }

        req.user = {
          id: usuario.id,
          nome: usuario.nome,
          email: usuario.email,
          tipo: usuario.tipo,
          assinatura: usuario.assinatura,
          statusPagamento: usuario.statusPagamento,
          planoExpiraEm: usuario.planoExpiraEm,
          mustChangePassword: usuario.mustChangePassword
        };
        req.usuarioId = usuario.id;

        // Gate global de troca de senha (padrão DVON): bloqueia o restante da
        // API até o usuário redefinir a senha. As rotas de sessão (/me e
        // change-password) usam `verificaSessao`, que ignora este gate.
        // Vale apenas para contas de cliente (USUARIO): ADMIN e COLABORADOR
        // trocam a senha quando quiserem, sem serem presos neste fluxo.
        if (
          exigirTrocaSenha &&
          usuario.mustChangePassword &&
          usuario.tipo !== 'ADMIN' &&
          usuario.tipo !== 'COLABORADOR'
        ) {
          return res.status(403).json({
            code: 'password_change_required',
            message: 'É necessário redefinir sua senha antes de continuar.'
          });
        }
      }
    } else {
      // Se não encontrou na tabela User, verificar se é um funcionário.
      // O token de funcionário carrega o usuarioId da empresa principal.
      const funcionario = await prisma.funcionario.findFirst({
        where: {
          usuarioId: usuarioId, // ID do usuário principal
          ativo: true
        },
        select: {
          id: true,
          nome: true,
          email: true,
          ativo: true,
          permissoes: true,
          usuarioId: true,
          usuario: {
            select: {
              id: true,
              nome: true,
              assinatura: true,
              planoExpiraEm: true
            }
          }
        }
      });

      if (!funcionario) {
        return res.status(401).json({ message: 'Usuário não encontrado' });
      }

      if (!funcionario.ativo) {
        return res.status(403).json({ message: 'Funcionário inativo' });
      }

      // Definir dados do funcionário
      req.user = {
        id: funcionario.id,
        nome: funcionario.nome,
        email: funcionario.email,
        tipo: 'FUNCIONARIO',
        assinatura: funcionario.usuario.assinatura,
        planoExpiraEm: funcionario.usuario.planoExpiraEm,
        usuarioPrincipalId: funcionario.usuarioId,
        permissoes: funcionario.permissoes || []
      };
      req.funcionario = req.user;
      req.funcionarioId = funcionario.id;
      req.usuarioId = funcionario.usuarioId; // ID do usuário principal
    }
    
    next();
  } catch (error) {
    console.log('❌ Token inválido:', error.message);
    return res.status(401).json({ message: 'Token inválido ou expirado' });
  }
  };

  return verificaToken;
};

const verificaToken = criarVerificaToken();
// Variante que autentica mas NÃO bloqueia contas expiradas/bloqueadas.
export const verificaTokenFlexivel = criarVerificaToken({ bloquearInadimplente: false });
// Variante mínima (padrão "requireSession" do DVON): apenas valida a sessão,
// sem bloquear inadimplência nem exigir troca de senha. Usada por /me e
// change-password, para que o usuário consiga se recuperar.
export const verificaSessao = criarVerificaToken({ bloquearInadimplente: false, exigirTrocaSenha: false });
export default verificaToken;
