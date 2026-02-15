export const routes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/pages/login/index.vue'),
    meta: {
      title: '登录',
      public: true,
    },
  },
  {
    path: '/',
    component: () => import('@/layouts/AdminShell.vue'),
    meta: {
      requiresAuth: true,
    },
    children: [
      {
        path: '',
        redirect: '/dashboard',
      },
      {
        path: 'dashboard',
        name: 'dashboard',
        component: () => import('@/pages/dashboard/index.vue'),
        meta: { title: '统计中心' },
      },
      {
        path: 'resource-apis',
        name: 'resource-apis',
        component: () => import('@/pages/resource-apis/index.vue'),
        meta: { title: '资源 API 管理' },
      },
      {
        path: 'content-management',
        name: 'content-management',
        component: () => import('@/pages/content-management/index.vue'),
        meta: { title: '内容管理' },
      },
      {
        path: 'content-management/:contentId',
        name: 'content-management-detail',
        component: () => import('@/pages/content-management/detail.vue'),
        meta: { title: '内容详情编辑' },
      },
      {
        path: 'content',
        name: 'content',
        component: () => import('@/pages/content/index.vue'),
        meta: { title: '采集库' },
      },
      {
        path: 'content/ingest-jobs/:jobId',
        name: 'content-ingest-job-detail',
        component: () => import('@/pages/content/job-detail.vue'),
        meta: { title: '采集任务详情' },
      },
      {
        path: 'match-jobs',
        name: 'match-jobs',
        component: () => import('@/pages/match-jobs/index.vue'),
        meta: { title: '资源检索任务' },
      },
      {
        path: 'manual-match',
        name: 'manual-match',
        component: () => import('@/pages/manual-match/index.vue'),
        meta: { title: '手动检索' },
      },
      {
        path: 'match-jobs/:jobId',
        name: 'match-job-detail',
        component: () => import('@/pages/match-jobs/job-detail.vue'),
        meta: { title: '资源检索任务详情' },
      },
      {
        path: 'review-queue',
        name: 'review-queue',
        component: () => import('@/pages/review-queue/index.vue'),
        meta: { title: '待确认匹配' },
      },
      {
        path: 'columns',
        name: 'columns',
        component: () => import('@/pages/columns/index.vue'),
        meta: { title: '栏目管理' },
      },
      {
        path: 'admin-users',
        name: 'admin-users',
        component: () => import('@/pages/admin-users/index.vue'),
        meta: { title: '管理员管理' },
      },
      {
        path: 'front-users',
        name: 'front-users',
        component: () => import('@/pages/front-users/index.vue'),
        meta: { title: '用户管理' },
      },
    ],
  },
]
