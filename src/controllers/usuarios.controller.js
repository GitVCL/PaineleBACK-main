import prisma from '../services/prisma.service.js';
import emailService from '../services/email.service.js';
import { v4 as uuidv4 } from 'uuid';

// Campos públicos de uma conta. As contas vêm do auth-service já completas
// (o `select` do Prisma é ignorado por esse cliente), então filtramos aqui —
// inclusive para nunca expor o hash da senha.
function selecionarUsuario(conta) {
  if (!conta) return null;
  return {
    id: conta.id,
    nome: conta.nome,
    email: conta.email,
    telefone: conta.telefone,
    tipo: conta.tipo,
    criadoEm: conta.criadoEm,
    assinatura: conta.assinatura,
    assinaturaPaga: conta.assinaturaPaga,
    planoExpiraEm: conta.planoExpiraEm
  };
}

const usuariosController = {
  // Listar todos os usuários da conta principal
  listar: async (req, res) => {
    try {
      const contaPrincipalId = req.usuarioId; // ID da conta principal

      const usuarios = await prisma.user.findMany({
        where: {
          id: contaPrincipalId // Buscar usuários com o mesmo ID da conta principal
        },
        orderBy: {
          criadoEm: 'desc'
        }
      });

      res.json({
        status: 200,
        message: 'Usuários listados com sucesso',
        usuarios: usuarios.map(selecionarUsuario)
      });
    } catch (error) {
      console.error('Erro ao listar usuários:', error);
      res.status(500).json({
        status: 500,
        message: 'Erro interno do servidor'
      });
    }
  },

  // Listar usuários cadastrados por um colaborador específico
  listarPorColaborador: async (req, res) => {
    try {
      const { colaboradorId } = req.params;
      
      if (!colaboradorId) {
        return res.status(400).json({
          status: 400,
          message: 'ID do colaborador é obrigatório'
        });
      }

      // Buscar usuários que foram cadastrados por este colaborador
      const usuarios = await prisma.user.findMany({
        where: {
          colaboradorId: colaboradorId // Campo que armazena quem cadastrou o usuário
        },
        orderBy: {
          criadoEm: 'desc'
        }
      });

      res.json({
        status: 200,
        message: 'Usuários do colaborador listados com sucesso',
        usuarios: usuarios.map(selecionarUsuario)
      });
    } catch (error) {
      console.error('Erro ao listar usuários do colaborador:', error);
      res.status(500).json({
        status: 500,
        message: 'Erro interno do servidor'
      });
    }
  },

  // Criar novo usuário com mesmo ID da conta principal
  criar: async (req, res) => {
    try {
      const { nome, email, senha, telefone, colaboradorId } = req.body;
      const contaPrincipalId = req.usuarioId; // ID da conta principal
      const usuarioLogado = req.user; // Dados do usuário logado

      // Validações básicas
      if (!nome || !email || !senha) {
        return res.status(400).json({
          status: 400,
          message: 'Nome, email e senha são obrigatórios'
        });
      }

      // Verificar se email já existe
      const emailExiste = await prisma.user.findUnique({
        where: { email }
      });

      if (emailExiste) {
        return res.status(409).json({
          status: 409,
          message: 'Email já está em uso'
        });
      }

      // Buscar dados da conta principal para copiar assinatura e plano
      let contaPrincipal;
      
      // Se é usuário principal, usar seus próprios dados
      contaPrincipal = await prisma.user.findUnique({
        where: { id: contaPrincipalId },
        select: {
          id: true,
          assinatura: true,
          planoExpiraEm: true
        }
      });
      
      if (!contaPrincipal) {
        return res.status(404).json({
          status: 404,
          message: 'Conta principal não encontrada'
        });
      }

      // Criar usuário vinculado à conta principal (B2B gratuito: sem verificação de email)
      const criado = await prisma.user.create({
        data: {
          nome,
          email,
          senha, // texto plano: o hash é feito pelo auth-service
          telefone: telefone || null,
          tipo: 'USUARIO', // Criar usuário normal
          principalId: contaPrincipal.id, // Vincular à conta principal
          assinatura: 'eterna', // Plano eterno
          planoExpiraEm: null, // Sem expiração
          emailVerificado: true,
          verificationToken: null,
          verificationCode: null,
          verificationTokenExpiry: null
        }
      });

      res.status(201).json({
        status: 201,
        message: 'Usuário criado com sucesso.',
        usuario: selecionarUsuario(criado)
      });
    } catch (error) {
      console.error('Erro ao criar usuário:', error);
      
      // Verificar se é erro de ID duplicado
      if (error.code === 'P2002') {
        return res.status(409).json({
          status: 409,
          message: 'Já existe um usuário com essas credenciais'
        });
      }
      
      res.status(500).json({
        status: 500,
        message: 'Erro interno do servidor'
      });
    }
  },

  // Atualizar usuário
  atualizar: async (req, res) => {
    try {
      const { id } = req.params;
      const { nome, email, telefone } = req.body;
      const contaPrincipalId = req.usuarioId;

      // Verificar se usuário existe
      const usuarioExiste = await prisma.user.findUnique({
        where: {
          email: id // Usar email como identificador único
        }
      });

      if (!usuarioExiste) {
        return res.status(404).json({
          status: 404,
          message: 'Usuário não encontrado'
        });
      }

      // Se email foi alterado, verificar se não está em uso
      if (email && email !== usuarioExiste.email) {
        const emailEmUso = await prisma.user.findUnique({
          where: { email }
        });

        if (emailEmUso) {
          return res.status(409).json({
            status: 409,
            message: 'Email já está em uso'
          });
        }
      }

      // Atualizar usuário
      const usuarioAtualizado = await prisma.user.update({
        where: { email: id },
        data: {
          ...(nome && { nome }),
          ...(email && { email }),
          ...(telefone !== undefined && { telefone })
        }
      });

      res.json({
        status: 200,
        message: 'Usuário atualizado com sucesso',
        usuario: selecionarUsuario(usuarioAtualizado)
      });
    } catch (error) {
      console.error('Erro ao atualizar usuário:', error);
      res.status(500).json({
        status: 500,
        message: 'Erro interno do servidor'
      });
    }
  },

  // Deletar usuário
  deletar: async (req, res) => {
    try {
      const { id } = req.params;
      const contaPrincipalId = req.usuarioId;

      // Verificar se usuário existe e pertence à conta
      const usuario = await prisma.user.findFirst({
        where: {
          id: contaPrincipalId,
          email: id // Usar email como identificador
        }
      });

      if (!usuario) {
        return res.status(404).json({
          status: 404,
          message: 'Usuário não encontrado'
        });
      }

      // Deletar usuário
      await prisma.user.delete({
        where: { email: id }
      });

      res.json({
        status: 200,
        message: 'Usuário deletado com sucesso'
      });
    } catch (error) {
      console.error('Erro ao deletar usuário:', error);
      res.status(500).json({
        status: 500,
        message: 'Erro interno do servidor'
      });
    }
  },

  // Alterar senha do usuário
  alterarSenha: async (req, res) => {
    try {
      const { id } = req.params;
      const { novaSenha } = req.body;
      const contaPrincipalId = req.usuarioId;

      if (!novaSenha) {
        return res.status(400).json({
          status: 400,
          message: 'Nova senha é obrigatória'
        });
      }

      // Verificar se usuário existe e pertence à conta
      const usuario = await prisma.user.findFirst({
        where: {
          id: contaPrincipalId,
          email: id
        }
      });

      if (!usuario) {
        return res.status(404).json({
          status: 404,
          message: 'Usuário não encontrado'
        });
      }

      // Atualizar senha (texto plano: o hash é feito pelo auth-service)
      await prisma.user.update({
        where: { email: id },
        data: { senha: novaSenha }
      });

      res.json({
        status: 200,
        message: 'Senha alterada com sucesso'
      });
    } catch (error) {
      console.error('Erro ao alterar senha:', error);
      res.status(500).json({
        status: 500,
        message: 'Erro interno do servidor'
      });
    }
  }
};

export default usuariosController;
