import prisma from '../services/prisma.service.js';

// Listar informações do usuário
export const obterPerfil = async (req, res) => {
  try {
    const usuarioId = req.usuarioId;

    // A conta vive no auth-service (cliente drop-in ignora o `select`).
    const usuario = await prisma.user.findUnique({ where: { id: usuarioId } });

    if (!usuario) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }

    // Os vínculos (produtos/vendas/assinaturas/pagamentos) vivem neste banco e
    // eram expostos via `_count` — contamos aqui manualmente.
    const [produtos, vendas, assinaturas, pagamentos] = await Promise.all([
      prisma.produto.count({ where: { usuarioId } }),
      prisma.venda.count({ where: { usuarioId } }),
      prisma.assinatura.count({ where: { usuarioId } }),
      prisma.pagamento.count({ where: { usuarioId } })
    ]);

    res.json({
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      telefone: usuario.telefone,
      criadoEm: usuario.criadoEm,
      assinatura: usuario.assinatura,
      planoExpiraEm: usuario.planoExpiraEm,
      _count: { produtos, vendas, assinaturas, pagamentos }
    });
  } catch (error) {
    console.error('Erro ao obter perfil do usuário:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
};

// Obter usuários vinculados ao colaborador
export const obterUsuariosPorColaborador = async (req, res) => {
  try {
    // Verificar se o usuário logado é um colaborador
    if (req.user.tipo !== 'COLABORADOR') {
      return res.status(403).json({ 
        error: 'Acesso negado. Apenas colaboradores podem acessar esta funcionalidade.' 
      });
    }

    const colaboradorId = req.user.id;
    
    const usuarios = await prisma.user.findMany({
      where: { colaboradorId },
      orderBy: { criadoEm: 'desc' }
    });

    res.json(
      usuarios.map((u) => ({
        id: u.id,
        nome: u.nome,
        email: u.email,
        telefone: u.telefone,
        assinatura: u.assinatura,
        planoExpiraEm: u.planoExpiraEm,
        criadoEm: u.criadoEm
      }))
    );
   } catch (error) {
     console.error('Erro ao obter usuários do colaborador:', error);
     res.status(500).json({ error: 'Erro interno do servidor' });
   }
 };

// Atualizar informações do usuário
export const atualizarPerfil = async (req, res) => {
  try {
    const usuarioId = req.usuarioId;
    const { nome, email, telefone } = req.body;

    // Verificar se o email já está em uso por outro usuário
    if (email) {
      const emailExistente = await prisma.user.findFirst({
        where: {
          email: email,
          id: { not: usuarioId }
        }
      });

      if (emailExistente) {
        return res.status(400).json({ error: 'Este email já está em uso' });
      }
    }

    const usuarioAtualizado = await prisma.user.update({
      where: { id: usuarioId },
      data: {
        ...(nome && { nome }),
        ...(email && { email }),
        ...(telefone && { telefone })
      }
    });

    res.json({
      id: usuarioAtualizado.id,
      nome: usuarioAtualizado.nome,
      email: usuarioAtualizado.email,
      telefone: usuarioAtualizado.telefone,
      criadoEm: usuarioAtualizado.criadoEm,
      assinatura: usuarioAtualizado.assinatura,
      planoExpiraEm: usuarioAtualizado.planoExpiraEm
    });
  } catch (error) {
    console.error('Erro ao atualizar perfil do usuário:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
};

// Excluir usuário e todos os dados relacionados
export const excluirConta = async (req, res) => {
  try {
    const usuarioId = req.usuarioId;
    const { confirmacao } = req.body;

    // Verificar se o usuário confirmou a exclusão
    if (confirmacao !== 'EXCLUIR_MINHA_CONTA') {
      return res.status(400).json({ 
        error: 'Para confirmar a exclusão, envie "confirmacao": "EXCLUIR_MINHA_CONTA"' 
      });
    }

    // Verificar se o usuário existe (a conta vive no auth-service).
    const usuario = await prisma.user.findUnique({ where: { id: usuarioId } });

    if (!usuario) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }

    // Contadores dos dados vinculados (relações removidas do banco de negócio).
    const contadores = {
      produtos: await prisma.produto.count({ where: { usuarioId } }),
      vendas: await prisma.venda.count({ where: { usuarioId } }),
      assinaturas: await prisma.assinatura.count({ where: { usuarioId } }),
      pagamentos: await prisma.pagamento.count({ where: { usuarioId } })
    };

    console.log(`🗑️ Iniciando exclusão do usuário ${usuario.email}`);
    console.log(`📊 Dados a serem excluídos:`, contadores);

    // Cascata manual: como a conta agora vive no auth-service, o
    // `onDelete: Cascade` antigo não atravessa os bancos — removemos aqui os
    // dados de negócio vinculados ao usuário antes de excluir a conta.
    await prisma.$transaction([
      prisma.itemVenda.deleteMany({ where: { venda: { usuarioId } } }),
      prisma.venda.deleteMany({ where: { usuarioId } }),
      prisma.codigoBarras.deleteMany({ where: { usuarioId } }),
      prisma.produto.deleteMany({ where: { usuarioId } }),
      prisma.despesa.deleteMany({ where: { usuarioId } }),
      prisma.pagamento.deleteMany({ where: { usuarioId } }),
      prisma.assinatura.deleteMany({ where: { usuarioId } }),
      prisma.solicitacaoRenovacao.deleteMany({ where: { usuarioId } }),
      prisma.movimentacaoConsole.deleteMany({ where: { usuarioId } }),
      prisma.notificacaoFuncionario.deleteMany({ where: { funcionario: { usuarioId } } }),
      prisma.funcionario.deleteMany({ where: { usuarioId } })
    ]);

    // Excluir a conta (no auth-service).
    await prisma.user.delete({
      where: { id: usuarioId }
    });

    console.log(`✅ Usuário ${usuario.email} e todos os dados relacionados foram excluídos com sucesso`);

    // Limpar o cookie de autenticação
    res.clearCookie('token');

    res.json({ 
      message: 'Conta excluída com sucesso. Todos os dados relacionados foram removidos.',
      dadosExcluidos: contadores
    });

  } catch (error) {
    console.error('Erro ao excluir conta do usuário:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
};

// Obter estatísticas da conta
export const estatisticasConta = async (req, res) => {
  try {
    const usuarioId = req.usuarioId;

    // A conta vive no auth-service; produtos/vendas/assinaturas/pagamentos
    // ficam neste banco e são buscados separadamente (relações removidas).
    const conta = await prisma.user.findUnique({ where: { id: usuarioId } });

    if (!conta) {
      return res.status(404).json({ error: 'Usuário não encontrado' });
    }

    const [produtos, vendas, assinaturas, pagamentos] = await Promise.all([
      prisma.produto.findMany({
        where: { usuarioId },
        select: { vendidos: true, valor: true, quantidade: true }
      }),
      prisma.venda.findMany({
        where: { usuarioId },
        select: {
          finalizada: true,
          createdAt: true,
          itensVenda: { select: { preco: true, quantidade: true } }
        }
      }),
      prisma.assinatura.count({ where: { usuarioId } }),
      prisma.pagamento.count({ where: { usuarioId } })
    ]);

    // Calcular estatísticas adicionais
    const totalProdutosVendidos = produtos.reduce((total, produto) => total + produto.vendidos, 0);
    const valorTotalEstoque = produtos.reduce((total, produto) => total + (produto.valor * produto.quantidade), 0);

    const vendasFinalizadas = vendas.filter(venda => venda.finalizada);
    const faturamentoTotal = vendasFinalizadas.reduce((total, venda) => {
      return total + venda.itensVenda.reduce((subtotal, item) => subtotal + (item.preco * item.quantidade), 0);
    }, 0);

    const resultado = {
      usuario: {
        id: conta.id,
        nome: conta.nome,
        email: conta.email,
        criadoEm: conta.criadoEm,
        assinatura: conta.assinatura,
        planoExpiraEm: conta.planoExpiraEm
      },
      contadores: {
        produtos: produtos.length,
        vendas: vendas.length,
        assinaturas,
        pagamentos
      },
      resumo: {
        totalProdutosVendidos,
        valorTotalEstoque,
        faturamentoTotal,
        vendasFinalizadas: vendasFinalizadas.length
      }
    };

    res.json(resultado);
  } catch (error) {
    console.error('Erro ao obter estatísticas da conta:', error);
    res.status(500).json({ error: 'Erro interno do servidor' });
  }
};