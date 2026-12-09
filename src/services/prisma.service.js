// src/services/prisma.service.js
import { PrismaClient } from '@prisma/client';
import { identidade } from './identidade.service.js';

// Implementação do padrão Singleton para o PrismaClient
// Isso garante que apenas uma instância do cliente seja criada
// e reutilizada em toda a aplicação, evitando múltiplas conexões

// Declaração global para desenvolvimento
const globalForPrisma = global;

// Verificar se já existe uma instância do PrismaClient no objeto global
const prisma = globalForPrisma.prisma || new PrismaClient({
  log: ['query', 'error', 'warn'], // Opcional: para logging em desenvolvimento
});

// Em ambiente de desenvolvimento (não-produção), salvamos a instância no objeto global
// para evitar a criação de múltiplas instâncias durante hot-reloads
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

// O model `User` saiu do banco de negócio: as contas (login/senha/admin/
// colaborador) agora vivem no auth-service. Injetamos o cliente de identidade
// em `prisma.user` para preservar a API antiga (prisma.user.findUnique, ...).
try {
  prisma.user = identidade.user;
} catch {
  Object.defineProperty(prisma, 'user', {
    value: identidade.user,
    writable: true,
    configurable: true,
  });
}

export default prisma;