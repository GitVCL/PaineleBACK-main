import bcrypt from 'bcrypt';

// Camada de senha no padrão do DVON: bcrypt com custo 12 + "pepper" opcional.
// O pepper concatena um segredo do servidor (PASSWORD_PEPPER) à senha em texto
// claro antes do hash. Como o pepper não está nos hashes antigos, eles deixam de
// validar — a base é migrada via redefinição de senha ("esqueci minha senha").
const SALT_ROUNDS = 12;

function comPepper(senhaPlana) {
  const pepper = process.env.PASSWORD_PEPPER || '';
  return pepper ? `${senhaPlana}:${pepper}` : senhaPlana;
}

export async function hashPassword(senhaPlana) {
  return bcrypt.hash(comPepper(senhaPlana), SALT_ROUNDS);
}

export async function verifyPassword(senhaPlana, hash) {
  if (!hash) return false;
  return bcrypt.compare(comPepper(senhaPlana), hash);
}

export default { hashPassword, verifyPassword };
