const permissions = [
  { key: 'resource.api.read', name: '查看资源API', description: '可查看资源API列表' },
  { key: 'resource.api.write', name: '编辑资源API', description: '可新增或编辑资源API' },
  { key: 'resource.api.test', name: '测试资源API', description: '可执行资源API连通性测试' },
  { key: 'resource.match.run', name: '执行资源匹配', description: '可发起单条/批量匹配任务' },
  { key: 'resource.match.review', name: '审核资源匹配', description: '可审核低置信候选并确认绑定' },
  { key: 'resource.match.retry', name: '重试资源匹配', description: '可重试失败任务' },
  { key: 'resource.match.view_logs', name: '查看匹配日志', description: '可查看任务和明细日志' },
  { key: 'content.read', name: '查看内容', description: '可查看内容列表与详情' },
  { key: 'content.edit', name: '编辑内容', description: '可编辑内容和状态' },
  { key: 'content.batch', name: '批量内容操作', description: '可批量操作内容' },
  { key: 'content.ingest', name: '采集内容', description: '可执行Bangumi采集' },
  { key: 'content.reset', name: '清空内容库', description: '可清空内容域数据（危险操作）' },
  { key: 'review.read', name: '查看审核队列', description: '可查看审核待处理内容' },
  { key: 'review.decide', name: '执行审核决策', description: '可通过或屏蔽内容' },
  { key: 'column.manage', name: '管理栏目', description: '可新增编辑栏目与分发内容' },
  { key: 'stats.view', name: '查看统计', description: '可查看后台统计指标' },
  { key: 'user.manage', name: '管理用户', description: '可管理用户账户' },
  { key: 'role.manage', name: '管理角色', description: '可管理角色及权限' },
  { key: 'perm.manage', name: '管理权限点', description: '可管理权限点映射' },
]

module.exports = {
  permissions,
}
