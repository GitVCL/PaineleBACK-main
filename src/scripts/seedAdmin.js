// Seed da conta de administrador do Painelé.
//
// A base é limpa (prisma db push --force-reset) e só o admin é recriado.
// O admin é o topo da hierarquia: cria colaboradores, e os colaboradores criam
// os usuários (clientes). Executar com: npm run seed
import 'dotenv/config';
import prisma from '../services/prisma.service.js';
import { hashPassword } from '../lib/password.js';

// Conta principal de administrador. Entra com senha normal (sem tela de troca
// obrigatória). A senha pode ser alterada depois dentro do sistema.
// ATENÇÃO: rodar este seed novamente redefine a senha para o valor abaixo.
const ADMIN_EMAIL = 'chat.vasconcelos@gmail.com';
const ADMIN_SENHA = '232311Andre';
const ADMIN_NOME = 'Andre Vasconcelos';

async function seedAdmin() {
  try {
    const senhaHash = ADMIN_SENHA ? await hashPassword(ADMIN_SENHA) : '';

    const admin = await prisma.user.upsert({
      where: { email: ADMIN_EMAIL },
      update: {
        nome: ADMIN_NOME,
        senha: senhaHash,
        tipo: 'ADMIN',
        emailVerificado: true,
        mustChangePassword: false
      },
      create: {
        nome: ADMIN_NOME,
        email: ADMIN_EMAIL,
        senha: senhaHash,
        tipo: 'ADMIN',
        emailVerificado: true,
        mustChangePassword: false,
        assinatura: 'eterna',
        assinaturaPaga: true,
        statusPagamento: 'PAGO',
        planoExpiraEm: null
      }
    });

    console.log(`✅ Admin garantido: ${admin.email} (login com senha normal)`);
  } catch (error) {
    console.error('❌ Erro ao criar o admin:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

seedAdmin();
