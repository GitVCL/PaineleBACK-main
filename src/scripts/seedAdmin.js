// Seed da conta de administrador do Painelé.
//
// A base é limpa (prisma db push --force-reset) e só o admin é recriado.
// O admin é o topo da hierarquia: cria colaboradores, e os colaboradores criam
// os usuários (clientes). Executar com: npm run seed
import prisma from '../services/prisma.service.js';
import { hashPassword } from '../lib/password.js';

const ADMIN_EMAIL = 'chat.vasconcelos@gmail.com';
const ADMIN_SENHA = '232311Andre';
const ADMIN_NOME = 'Andre Vasconcelos';

async function seedAdmin() {
  try {
    const senhaHash = await hashPassword(ADMIN_SENHA);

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

    console.log(`✅ Admin garantido: ${admin.email} (tipo ${admin.tipo})`);
  } catch (error) {
    console.error('❌ Erro ao criar o admin:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

seedAdmin();
