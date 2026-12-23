import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { http } from '@/api/http';

/** @import { AppLoginRequest, LoginRequest, LoginResponse, MeResponse } from '@selcos/shared' */

// sessionStorage 只在同一個分頁有效：開新分頁需重新登入，並會讓舊分頁的登入失效
const STORAGE_KEY = 'selcos.auth';

/**
 * @typedef {object} Saved
 * @property {string} token
 * @property {MeResponse} me
 */

/** @returns {Saved | null} */
function load() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** @param {Saved | null} value */
function save(value) {
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // 無痕模式等無法存取時，只在記憶體中保留
  }
}

export const useAuthStore = defineStore('auth', () => {
  const saved = load();
  const token = ref(/** @type {string | null} */ (saved?.token ?? null));
  const me = ref(/** @type {MeResponse | null} */ (saved?.me ?? null));
  /** 被登出時要在登入頁顯示的訊息 */
  const notice = ref('');

  const expiresAt = computed(() => (me.value ? new Date(me.value.expiresAt).getTime() : 0));
  const isLoggedIn = computed(() => Boolean(token.value) && expiresAt.value > Date.now());

  function clear(message = '') {
    token.value = null;
    me.value = null;
    notice.value = message;
    save(null);
  }

  /** @param {LoginResponse} data */
  function apply(data) {
    const { token: t, ...rest } = data;
    token.value = t;
    me.value = rest;
    notice.value = '';
    save({ token: t, me: rest });
  }

  /** @param {LoginRequest} req */
  async function login(req) {
    /** @type {{ data: LoginResponse }} */
    const { data } = await http.post('/auth/login', req);
    apply(data);
  }

  /**
   * 學校手機 App 代登（App 以 /app#token=… 開啟選課系統）
   * @param {string} appToken
   */
  async function appLogin(appToken) {
    /** @type {AppLoginRequest} */
    const req = { token: appToken };
    /** @type {{ data: LoginResponse }} */
    const { data } = await http.post('/auth/app-login', req);
    apply(data);
  }

  async function logout(message = '您已成功登出選課系統！') {
    try {
      if (token.value) await http.post('/auth/logout');
    } finally {
      clear(message);
    }
  }

  return { token, me, notice, expiresAt, isLoggedIn, login, appLogin, logout, clear };
});
