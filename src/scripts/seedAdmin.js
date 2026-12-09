// Seed da conta de administrador do Painelé.
//
// As contas (login/senha/admin) NÃO vivem mais neste banco: elas pertencem ao
// auth-service. Este script cria/atualiza o admin através do cliente de
// identidade (services/identidade.service.js), que fala com a API interna do
// auth-service — então o auth-service precisa estar acessível (AUTH_SERVICE_URL).
// Executar com: npm run seed
import 'dotenv/config';
import prisma from '../services/prisma.service.js';

// Conta principal de administrador. Entra com senha normal (sem tela de troca
// obrigatória). A senha pode ser alterada depois dentro do sistema.
// ATENÇÃO: rodar este seed novamente redefine a senha para o valor abaixo.
// Mesmo e-mail do auth-service (src/lib/ensure-admin.ts) para não duplicar a
// conta admin: as contas vivem no banco do auth-service.
const ADMIN_EMAIL = 'chat.vasconcelos@admin.com';
const ADMIN_SENHA = '232311Andre';
const ADMIN_NOME = 'Andre Vasconcelos';

async function seedAdmin() {
  try {
    const admin = await prisma.user.upsert({
      where: { email: ADMIN_EMAIL },
      update: {
        nome: ADMIN_NOME,
        senha: ADMIN_SENHA, // texto plano: o hash é feito pelo auth-service
        tipo: 'ADMIN',
        emailVerificado: true,
        mustChangePassword: false
      },
      create: {
        nome: ADMIN_NOME,
        email: ADMIN_EMAIL,
        senha: ADMIN_SENHA, // texto plano: o hash é feito pelo auth-service
        tipo: 'ADMIN',
        emailVerificado: true,
        mustChangePassword: false,
        assinatura: 'eterna',
        assinaturaPaga: true,
        statusPagamento: 'PAGO',
        planoExpiraEm: null
      }
    });

    console.log(`✅ Admin garantido: ${admin?.email} (login com senha normal)`);
  } catch (error) {
    console.error('❌ Erro ao criar o admin:', error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

seedAdmin();
