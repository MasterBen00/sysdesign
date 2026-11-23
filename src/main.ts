import { createApp } from 'vue'
import { createRouter, createWebHistory } from 'vue-router'
import './style.css'
import App from './App.vue'
import { challengeById } from '@shared/challenges'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: () => import('./pages/Landing.vue'), meta: { title: 'System Design Playground · Stress-test architectures' } },
    { path: '/play', component: () => import('./pages/PlayPage.vue'), meta: { title: 'Playground · System Design Playground' } },
    { path: '/challenges', component: () => import('./pages/ChallengesPage.vue'), meta: { title: 'Challenges · System Design Playground' } },
    {
      path: '/challenges/:id',
      component: () => import('./pages/ChallengePage.vue'),
      props: (r) => ({ challenge: challengeById(String(r.params.id)) }),
      beforeEnter: (to) => (challengeById(String(to.params.id)) ? true : '/challenges'),
    },
    { path: '/d/:id([0-9A-Za-z]{10})', component: () => import('./pages/SharedPage.vue'), props: true, meta: { title: 'Shared design · System Design Playground' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: (to, from) => (to.path === from.path ? undefined : { top: 0 }),
})

router.afterEach((to) => {
  const c = to.path.startsWith('/challenges/') ? challengeById(String(to.params.id)) : undefined
  document.title = c ? `${c.title} · Challenges · System Design Playground` : ((to.meta.title as string) ?? 'System Design Playground')
})

createApp(App).use(router).mount('#app')
