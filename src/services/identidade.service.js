// src/services/identidade.service.js
//
// CLIENTE DE IDENTIDADE — fala com a API interna do auth-service.
//
// A partir da separação de bancos, o backend de negócio NÃO guarda mais contas:
// logins, senhas, admins e colaboradores vivem no banco do auth-service. Este
// módulo é o único ponto que conversa com essas contas, via HTTP interno
// (header X-Internal-Api-Key), com o mesmo "formato de conta" que o backend já
// usava (nome, senha, tipo, assinatura, ...).
//
// `prisma.service.js` injeta este objeto em `prisma.user` — assim os ~56 usos
// antigos de `prisma.user.*` continuam funcionando sem reescrever a lógica de
// negócio. Os métodos imitam a API do Prisma (findUnique, findFirst, findMany,
// create, update, delete, count, upsert).
//
// Senha: `senha`/`password` na ENTRADA é sempre TEXTO PLANO (o hash acontece
// somente no auth-service); na SAÍDA, `senha` é o hash armazenado.
import axios from 'axios';

// Normaliza a URL do auth-service. A Railway às vezes fornece só o host interno
// (ex.: "paineleauth-main.railway.internal"), sem o esquema. Sem o "http://" o
// axios lança ERR_INVALID_URL e o login retorna 500.
// - Sem porta e sem esquema  → assume HTTP interno na porta do serviço (:3002).
// - Sem porta e com http://  → assume HTTP interno na porta do serviço (:3002).
// - Sem porta e com https:// → mantém HTTPS na 443 (domínio público).
// - Com porta                → preserva exatamente o informado.
function normalizarUrl(raw) {
  const valor = String(raw || '').trim().replace(/\/+$/, '');
  const comEsquema = /^https?:\/\//i.test(valor) ? valor : `http://${valor}`;
  try {
    const { protocol, hostname, port } = new URL(comEsquema);
    if (port) return `${protocol}//${hostname}:${port}`;
    if (protocol === 'https:') return `${protocol}//${hostname}`;
    return `${protocol}//${hostname}:3002`;
  } catch {
    return comEsquema;
  }
}

const baseURL = normalizarUrl(process.env.AUTH_SERVICE_URL || 'http://localhost:3002');
const apiKey = process.env.INTERNAL_API_KEY || '';
const timeout = Number(process.env.AUTH_HTTP_TIMEOUT_MS || 15000);

const http = axios.create({
  baseURL,
  timeout,
  headers: apiKey ? { 'X-Internal-Api-Key': apiKey } : {},
});

// Anexa contexto ao erro do axios (URL alvo, status HTTP e código) para que o
// log do backend mostre a causa real quando o auth-service não responde.
http.interceptors.response.use(
  (res) => res,
  (err) => {
    const url = err?.config?.url || '';
    const detalhes = [
      `url=${baseURL}${url}`,
      err?.response?.status ? `status=${err.response.status}` : null,
      err?.code ? `code=${err.code}` : null,
      `msg=${err?.message || 'erro desconhecido'}`,
    ].filter(Boolean);
    err.message = `[identidade] ${detalhes.join(' | ')}`;
    return Promise.reject(err);
  },
);

// Campos que a API interna aceita no PATCH (ver account.mapper.ts do auth).
const PATCHABLE = [
  'nome',
  'email',
  'tipo',
  'telefone',
  'empresa',
  'assinatura',
  'planoExpiraEm',
  'assinaturaPaga',
  'statusPagamento',
  'emailVerificado',
  'mustChangePassword',
  'verificationToken',
  'verificationTokenExpiry',
  'verificationCode',
  'dataInicioTeste',
  'diasTestRestantes',
  'principalId',
  'colaboradorId',
  'proximoVencimento',
  'valorMensalidade',
  'valorTotal',
  'resetToken',
  'resetTokenExpiry',
];

function pickPatchable(data = {}) {
  const out = {};
  for (const key of PATCHABLE) {
    if (data[key] !== undefined) out[key] = data[key];
  }
  return out;
}

function isNotFound(err) {
  return err?.response?.status === 404;
}

async function fetchById(id) {
  if (!id) return null;
  try {
    const { data } = await http.get(`/internal/users/${encodeURIComponent(id)}`);
    return data?.user ?? null;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

async function fetchByEmail(email) {
  if (!email) return null;
  try {
    const { data } = await http.get(`/internal/users/by-email/${encodeURIComponent(email)}`);
    return data?.user ?? null;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

async function listAll(tipo) {
  const { data } = await http.get('/internal/users', { params: tipo ? { tipo } : {} });
  return Array.isArray(data?.users) ? data.users : [];
}

async function patchById(id, patch) {
  const { data } = await http.patch(`/internal/users/${encodeURIComponent(id)}`, patch);
  return data?.user ?? null;
}

/** Compara um usuário com um filtro estilo Prisma (igualdade + { not, in }). */
function matchesWhere(user, where) {
  if (!where) return true;
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined || value === null) return true;
    if (typeof value === 'object') {
      if ('not' in value) return user[key] !== value.not;
      if ('in' in value) return Array.isArray(value.in) && value.in.includes(user[key]);
      return true;
    }
    return user[key] === value;
  });
}

async function findOneByWhere(where = {}) {
  const { id, email, tipo } = where;
  let candidates;
  if (typeof id === 'string' && id) {
    const user = await fetchById(id);
    candidates = user ? [user] : [];
  } else if (typeof email === 'string' && email) {
    const user = await fetchByEmail(email);
    candidates = user ? [user] : [];
  } else {
    candidates = await listAll(typeof tipo === 'string' ? tipo : undefined);
  }
  return candidates.find((user) => matchesWhere(user, where)) ?? null;
}

function applyOrder(users, orderBy) {
  if (!orderBy || typeof orderBy !== 'object') return users;
  const [[field, dir]] = Object.entries(orderBy);
  const factor = dir === 'desc' ? -1 : 1;
  return [...users].sort((a, b) => {
    const av = a[field];
    const bv = b[field];
    if (av === bv) return 0;
    return av > bv ? factor : -factor;
  });
}

// ---------------------------------------------------------------------------
// Delegate `user` no formato do Prisma
// ---------------------------------------------------------------------------

async function findUnique({ where } = {}) {
  return findOneByWhere(where || {});
}

async function findFirst({ where } = {}) {
  return findOneByWhere(where || {});
}

async function findMany({ where = {}, orderBy, take, skip } = {}) {
  const tipo = typeof where?.tipo === 'string' ? where.tipo : undefined;
  let users = await listAll(tipo);
  if (where && Object.keys(where).length > 0) {
    users = users.filter((user) => matchesWhere(user, where));
  }
  users = applyOrder(users, orderBy);
  if (skip) users = users.slice(skip);
  if (typeof take === 'number' && take >= 0) users = users.slice(0, take);
  return users;
}

async function create({ data = {} } = {}) {
  const plain = data.senha ?? data.password;
  const payload = {
    email: data.email,
    nome: data.nome ?? data.name ?? null,
    ...(data.tipo !== undefined ? { tipo: data.tipo } : {}),
    ...(plain !== undefined && plain !== null ? { password: plain } : {}),
  };
  const { data: res } = await http.post('/internal/users', payload);
  let user = res?.user ?? null;
  const patch = pickPatchable(data);
  if (user && Object.keys(patch).length > 0) {
    user = (await patchById(user.id, patch)) ?? user;
  }
  return user;
}

async function update({ where = {}, data = {} } = {}) {
  const current = await findOneByWhere(where);
  if (!current) throw new Error('Conta não encontrada.');

  const plain = data.senha ?? data.password;
  const patch = pickPatchable(data);

  if (plain) {
    await http.post(`/internal/users/${encodeURIComponent(current.id)}/password`, { password: plain });
  }
  if (Object.keys(patch).length === 0) {
    return plain ? (await fetchById(current.id)) ?? current : current;
  }
  return (await patchById(current.id, patch)) ?? current;
}

async function updateMany({ where = {}, data = {} } = {}) {
  const users = await findMany({ where });
  for (const user of users) {
    await update({ where: { id: user.id }, data });
  }
  return { count: users.length };
}

async function remove({ where = {} } = {}) {
  const current = await findOneByWhere(where);
  if (!current) throw new Error('Conta não encontrada.');
  await http.delete(`/internal/users/${encodeURIComponent(current.id)}`);
  return current;
}

async function deleteMany({ where = {} } = {}) {
  const users = await findMany({ where });
  for (const user of users) {
    await http.delete(`/internal/users/${encodeURIComponent(user.id)}`);
  }
  return { count: users.length };
}

async function count({ where = {} } = {}) {
  if (!where || Object.keys(where).length === 0) {
    return (await listAll()).length;
  }
  const tipo = typeof where.tipo === 'string' ? where.tipo : undefined;
  const users = await listAll(tipo);
  return users.filter((user) => matchesWhere(user, where)).length;
}

async function upsert({ where = {}, create: createData = {}, update: updateData = {} } = {}) {
  const existing = await findOneByWhere(where);
  if (existing) return update({ where: { id: existing.id }, data: updateData });
  return create({ data: createData });
}

// ---------------------------------------------------------------------------
// Helpers de identidade (login / senha / lotes)
// ---------------------------------------------------------------------------

/** Valida e-mail + senha no auth-service. Retorna a conta ou null. */
async function verifyCredentials(email, password) {
  try {
    const { data } = await http.post('/internal/verify-credentials', { email, password });
    return data?.valid ? data.user : null;
  } catch (err) {
    if (isNotFound(err) || err?.response?.status === 400 || err?.response?.status === 401) {
      return null;
    }
    throw err;
  }
}

/** true/false para conferir uma senha sem expor o hash. */
async function checkPassword(email, password) {
  return (await verifyCredentials(email, password)) !== null;
}

/** Redefine a senha (texto plano) de uma conta pelo id. */
async function setPassword(id, password) {
  await http.post(`/internal/users/${encodeURIComponent(id)}/password`, { password });
}

/** Busca várias contas por id (para "joins" manuais com outras tabelas). */
async function byIds(ids = []) {
  const unique = [...new Set(ids.filter(Boolean))];
  const users = await Promise.all(unique.map((id) => fetchById(id)));
  return users.filter(Boolean);
}

/** Lista contas por tipo (ADMIN | COLABORADOR | USUARIO). */
async function listByTipo(tipo) {
  return listAll(tipo);
}

export const identidade = {
  user: {
    findUnique,
    findFirst,
    findMany,
    create,
    update,
    updateMany,
    delete: remove,
    deleteMany,
    count,
    upsert,
  },
  verifyCredentials,
  checkPassword,
  setPassword,
  byIds,
  listByTipo,
};

export default identidade;
