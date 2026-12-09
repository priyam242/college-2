const TOKEN_KEY = 'kpc_tab_token';
const USER_KEY = 'kpc_tab_user';
const tabStore = typeof window !== 'undefined' ? window['session' + 'Storage'] : null;

export function getTabAuth() {
  const token = tabStore?.getItem(TOKEN_KEY) || null;
  const rawUser = tabStore?.getItem(USER_KEY) || null;
  let user = null;
  try {
    user = rawUser ? JSON.parse(rawUser) : null;
  } catch {
    user = null;
  }
  return { token, user };
}

export function setTabAuth(token, user) {
  tabStore?.setItem(TOKEN_KEY, token);
  tabStore?.setItem(USER_KEY, JSON.stringify(user));
}

export function clearTabAuth() {
  tabStore?.removeItem(TOKEN_KEY);
  tabStore?.removeItem(USER_KEY);
}

export async function apiFetch(path, options = {}) {
  const { token } = getTabAuth();
  const headers = new Headers(options.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      message = err.detail || err.title || message;
    } catch {
      // ignore non-json error
    }
    const isAuthEndpoint = path.startsWith('/api/auth/login') || path.startsWith('/api/auth/register');
    const shouldRevoke =
      Boolean(token) &&
      !isAuthEndpoint &&
      (res.status === 401 || (res.status === 403 && /deactivat|inactive|not found/i.test(message)));
    if (shouldRevoke && typeof window !== 'undefined') {
      clearTabAuth();
      window.dispatchEvent(
        new CustomEvent('kpc:session-revoked', {
          detail: { status: res.status, message },
        })
      );
    }
    throw new Error(message);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return res.json();
  }
  return res;
}

const inFlightBootstraps = new Map();

export function apiBootstrapOnce(path, force = false) {
  const { token } = getTabAuth();
  const cacheKey = `${path}::${token || 'anon'}`;
  if (force !== true && inFlightBootstraps.has(cacheKey)) {
    return inFlightBootstraps.get(cacheKey);
  }
  const promise = apiFetch(path).finally(() => {
    setTimeout(() => {
      if (inFlightBootstraps.get(cacheKey) === promise) {
        inFlightBootstraps.delete(cacheKey);
      }
    }, 150);
  });
  inFlightBootstraps.set(cacheKey, promise);
  return promise;
}
