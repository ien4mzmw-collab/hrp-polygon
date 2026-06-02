import { createRouter, createWebHistory } from 'vue-router'
import { STORAGE_TOKEN_KEY } from '../constants/storage'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      redirect: '/login',
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('../views/LoginView.vue'),
      meta: { guestOnly: true },
    },
    {
      path: '/projects',
      name: 'projects',
      component: () => import('../views/ProjectSelectionView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/projects/:projectUUID/map',
      name: 'project-map',
      component: () => import('../views/ProjectMapView.vue'),
      meta: { requiresAuth: true },
    },
  ],
})

router.beforeEach((to) => {
  const token = localStorage.getItem(STORAGE_TOKEN_KEY)

  if (to.meta.requiresAuth && !token) {
    return { name: 'login' }
  }

  if (to.meta.guestOnly && token) {
    return { name: 'projects' }
  }
})

export default router
