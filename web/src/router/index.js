import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/selection' },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
    // 學校手機 App 入口：/app#token=…（憑證放在 # 後面，不會送到伺服器記錄或 Referer）
    { path: '/app', name: 'app', component: () => import('@/views/AppLoginView.vue') },
    {
      path: '/selection',
      name: 'selection',
      component: () => import('@/views/SelectionView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

router.beforeEach((to) => {
  const auth = useAuthStore();
  if (to.meta.requiresAuth && !auth.isLoggedIn) {
    if (auth.token) auth.clear('選課時間已到，請重新登入。');
    return { name: 'login' };
  }
  if (to.name === 'login' && auth.isLoggedIn) return { name: 'selection' };
});
