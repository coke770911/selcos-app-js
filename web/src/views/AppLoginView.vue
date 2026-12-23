<script setup>
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { NAlert, NButton, NCard, NSpin } from 'naive-ui';
import { errorMessage } from '@/api/http';
import { useAuthStore } from '@/stores/auth';

/**
 * 學校手機 App 入口：App 後端簽發一次性憑證，以 /app#token=… 在 WebView 開啟。
 * 驗證成功直接進選課畫面，不用再輸入帳密與驗證碼；失敗時可改用帳號密碼登入。
 */

const router = useRouter();
const auth = useAuthStore();
const error = ref('');

/**
 * 從網址 # 後面取出憑證，並立刻從網址列移除，避免被複製、分享或留在瀏覽紀錄
 * @returns {string}
 */
function takeTokenFromUrl() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const token = params.get('token') ?? '';
  window.history.replaceState(window.history.state, '', window.location.pathname);
  return token;
}

onMounted(async () => {
  const token = takeTokenFromUrl();
  if (!token) {
    error.value = '找不到 App 登入憑證，請回到 App 重新開啟選課。';
    return;
  }
  try {
    await auth.appLogin(token);
    await router.replace({ name: 'selection' });
  } catch (err) {
    error.value = errorMessage(err);
  }
});
</script>

<template>
  <div class="min-h-screen grid place-items-center px-4">
    <NCard class="max-w-md w-full shadow-xl" :bordered="false">
      <div v-if="!error" class="flex items-center gap-3 py-4">
        <NSpin size="small" />
        <span>正在以學校 App 身分登入選課系統…</span>
      </div>
      <template v-else>
        <NAlert type="error" :bordered="false" class="mb-4">{{ error }}</NAlert>
        <NButton block @click="router.replace({ name: 'login' })">改用帳號密碼登入</NButton>
      </template>
    </NCard>
  </div>
</template>
