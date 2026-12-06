import jwt from 'jsonwebtoken';

// Sessão no padrão do DVON: JWT HS256 guardado em cookie HttpOnly.
// O token NUNCA é exposto ao JavaScript do frontend.
export const AUTH_COOKIE_NAME = process.env.AUTH_COOKIE_NAME || 'cut_session';

const DIAS_EXPIRACAO = Number(process.env.JWT_EXPIRES_IN_DAYS) || 14;
export const SESSION_TTL_SECONDS = DIAS_EXPIRACAO * 24 * 60 * 60;

const emProducao = () => process.env.NODE_ENV === 'production';

// Opções do cookie de sessão. Em produção (front e back em domínios distintos,
// ex.: Railway) usa SameSite=None + Secure; em desenvolvimento usa Lax.
function opcoesCookie(maxAgeSeconds) {
  return {
    httpOnly: true,
    secure: emProducao(),
    sameSite: emProducao() ? 'None' : 'Lax',
    path: '/',
    maxAge: maxAgeSeconds * 1000,
  };
}

export function signSessionToken(payload, ttlSeconds = SESSION_TTL_SECONDS) {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET não configurado');
  }
  return jwt.sign(payload, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: ttlSeconds,
  });
}

export function verifySessionToken(token) {
  if (!token) return null;
  try {
    return jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

export function setAuthCookie(res, token, ttlSeconds = SESSION_TTL_SECONDS) {
  res.cookie(AUTH_COOKIE_NAME, token, opcoesCookie(ttlSeconds));
}

export function clearAuthCookie(res) {
  const { maxAge, ...semMaxAge } = opcoesCookie(SESSION_TTL_SECONDS);
  res.clearCookie(AUTH_COOKIE_NAME, semMaxAge);
}

export function getSessionToken(req) {
  return (
    req.cookies?.[AUTH_COOKIE_NAME] ||
    req.headers.authorization?.replace('Bearer ', '') ||
    null
  );
}

export default {
  AUTH_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionToken,
  verifySessionToken,
  setAuthCookie,
  clearAuthCookie,
  getSessionToken,
};
