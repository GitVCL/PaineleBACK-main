// src/config/planos.js
// Definição central dos planos comerciais do Painelé.
//
//   PRO     -> R$  69,99  -> tudo, EXCETO múltiplos funcionários / comissões.
//   PREMIUM -> R$ 119,99  -> tudo + até 4 funcionários + comissões.
//
// Os preços são a única fonte de verdade (em reais e em centavos) usada pelos
// gateways de pagamento (stripe-gateway / woovi-gateway).

export const PLANOS = {
  PRO: {
    id: 'PRO',
    nome: 'Plano PRO',
    descricao: 'Painele plano PRO',
    preco: 69.99,
    precoCentavos: 6999,
    dias: 30,
    temFuncionarios: false,
    maxFuncionarios: 0,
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
    preco: 119.99,
    precoCentavos: 11999,
    dias: 30,
    temFuncionarios: true,
    maxFuncionarios: 4,
    temComissoes: true,
    recursos: [
      'Tudo do plano PRO',
      'Até 4 funcionários',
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

// Somente o plano PREMIUM libera funcionários (até 4). O PRO não tem a página.
export function temAcessoFuncionarios(assinatura) {
  const plano = planoEfetivo(assinatura);
  return plano ? plano.maxFuncionarios > 0 : false;
}

// Quantidade máxima de funcionários permitida pelo plano (0 = sem acesso).
export function limiteFuncionarios(assinatura) {
  const plano = planoEfetivo(assinatura);
  return plano ? plano.maxFuncionarios : 0;
}
