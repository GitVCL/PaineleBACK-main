// src/config/planos.js
// Definição central dos planos comerciais do Painelé.
//
//   PRO     -> R$  89,90  -> tudo, EXCETO múltiplos funcionários / comissões.
//   PREMIUM -> R$ 149,90  -> tudo + múltiplos funcionários + comissões.
//
// Os preços são a única fonte de verdade (em reais e em centavos) usada pelos
// gateways de pagamento (stripe-gateway / woovi-gateway).

export const PLANOS = {
  PRO: {
    id: 'PRO',
    nome: 'Plano PRO',
    descricao: 'Painele plano PRO',
    preco: 89.9,
    precoCentavos: 8990,
    dias: 30,
    temFuncionarios: false,
    temComissoes: false,
    recursos: [
      'Controle de estoque',
      'Vendas ilimitadas',
      'Registro de despesas',
      'Relatórios avançados',
      'Códigos de barras',
      'Suporte via WhatsApp'
    ]
  },
  PREMIUM: {
    id: 'PREMIUM',
    nome: 'Plano PREMIUM',
    descricao: 'Painele plano PREMIUM',
    preco: 149.9,
    precoCentavos: 14990,
    dias: 30,
    temFuncionarios: true,
    temComissoes: true,
    recursos: [
      'Tudo do plano PRO',
      'Múltiplos funcionários',
      'Comissões por funcionário',
      'Suporte via WhatsApp e presencial'
    ]
  }
};

// Aliases aceitos para não quebrar dados legados (ex.: assinaturas antigas
// gravadas como "basico").
const ALIASES = {
  BASICO: 'PRO',
  PRO: 'PRO',
  PREMIUM: 'PREMIUM'
};

export function normalizarPlanoId(planoId) {
  if (!planoId) return null;
  const chave = String(planoId).trim().toUpperCase();
  return ALIASES[chave] || null;
}

export function getPlano(planoId) {
  const id = normalizarPlanoId(planoId);
  return id ? PLANOS[id] : null;
}

export function listarPlanos() {
  return Object.values(PLANOS);
}

// Plano efetivo a partir do valor persistido em `User.assinatura` (minúsculo).
export function planoEfetivo(assinatura) {
  const chave = String(assinatura || '').trim().toLowerCase();
  if (chave === 'premium') return PLANOS.PREMIUM;
  if (chave === 'pro' || chave === 'basico') return PLANOS.PRO;
  return null;
}

// Somente o plano PRO restringe o acesso a múltiplos funcionários. Qualquer
// outro valor (premium / enterprise / legado "eterna") mantém o acesso, para
// não bloquear contas antigas que ainda não passaram pelo novo fluxo.
export function temAcessoFuncionarios(assinatura) {
  const plano = planoEfetivo(assinatura);
  return plano ? plano.temFuncionarios : true;
}
