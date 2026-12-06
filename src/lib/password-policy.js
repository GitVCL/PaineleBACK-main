// Política de senha no padrão do DVON: mínimo 8 caracteres, com ao menos uma
// letra minúscula, uma maiúscula e um número. Retorna a mensagem de erro ou
// null quando a senha é válida.
export function validatePasswordPolicy(senha) {
  const valor = String(senha ?? '');
  if (valor.length < 8) return 'A senha deve ter pelo menos 8 caracteres.';
  if (!/[a-z]/.test(valor)) return 'A senha deve conter pelo menos uma letra minúscula.';
  if (!/[A-Z]/.test(valor)) return 'A senha deve conter pelo menos uma letra maiúscula.';
  if (!/[0-9]/.test(valor)) return 'A senha deve conter pelo menos um número.';
  return null;
}

export default { validatePasswordPolicy };
