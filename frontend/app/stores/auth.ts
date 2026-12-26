import { defineStore } from "pinia";
import type { TokenResponse, User } from "~~/shared/types/api";
import { apiFetch, statusOf, useAuthTokens } from "~/services/api/client";
import { allSent, sendWaiting } from "~/stores/habits";

function resetUserData() {
  useCacheStore().clear();
  useHabitsStore().$reset();
  useRoomStore().$reset();
  useRoomViewStore().$reset();
}

export const useAuthStore = defineStore("auth", {
  state: () => ({
    user: null as User | null,
    ready: false,
  }),
  getters: {
    isLoggedIn: (state) => state.user !== null,
  },
  actions: {
    _setUser(user: User | null) {
      if (this.user?.id !== user?.id) resetUserData();
      this.user = user;
    },

    _applyTokens(response: TokenResponse) {
      const { access, refresh } = useAuthTokens();
      access.value = response.access_token;
      refresh.value = response.refresh_token;
      this._setUser(response.user);
      this.ready = true;
    },

    async loginWithTelegram(idToken: string) {
      const response = await apiFetch<TokenResponse>("/auth/telegram", {
        method: "POST",
        body: { id_token: idToken },
      });
      this._applyTokens(response);
    },

    /** Mini App flow — logs in with the initData Telegram injects into the webview. */
    async loginWithTelegramMiniApp(initData: string) {
      const response = await apiFetch<TokenResponse>("/auth/telegram/miniapp", {
        method: "POST",
        body: { init_data: initData },
      });
      this._applyTokens(response);
    },

    /** Redirect (authorization code) flow — used where popups are blocked. */
    async loginWithTelegramCode(code: string, codeVerifier: string, redirectUri: string) {
      const response = await apiFetch<TokenResponse>("/auth/telegram/code", {
        method: "POST",
        body: { code, code_verifier: codeVerifier, redirect_uri: redirectUri },
      });
      this._applyTokens(response);
    },

    async loginTestMode() {
      const response = await apiFetch<TokenResponse>("/auth/test-login", { method: "POST" });
      this._applyTokens(response);
    },

    /** Loads the current user if a token exists. Safe to call on app start. */
    async restore() {
      const { access, refresh } = useAuthTokens();
      if (access.value || refresh.value) {
        try {
          this._setUser(await apiFetch<User>("/me"));
        } catch (error) {
          this._setUser(null);
          const status = statusOf(error);
          // Transient failure (network, 5xx): stay not-ready so the next
          // navigation retries instead of treating it as logged out.
          if (status !== 401 && status !== 403) return;
        }
      } else {
        this._setUser(null);
      }
      this.ready = true;
    },

    /** Re-reads the signed-in user, ignoring an answer that lands after a logout or user switch. */
    async refreshUser() {
      const cache = useCacheStore();
      const session = cache.session();
      const user = await apiFetch<User>("/me");
      if (cache.session() === session) this._setUser(user);
    },

    async logout() {
      sendWaiting();
      await allSent();
      const { access, refresh } = useAuthTokens();
      if (refresh.value) {
        await apiFetch("/auth/logout", {
          method: "POST",
          body: { refresh_token: refresh.value },
        }).catch(() => {});
      }
      access.value = null;
      refresh.value = null;
      this._setUser(null);
      navigateTo("/app");
    },
  },
});
