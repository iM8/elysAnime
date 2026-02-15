const STATUS_TEXT_MAP = {
  // User / Invite
  ACTIVE: '正常',
  DISABLED: '已禁用',
  USED: '已用完',

  // Workflow
  INGESTING: '采集中',
  PENDING_REVIEW: '待审核',
  PUBLISHED: '已发布',
  BLOCKED: '已屏蔽',

  // Resource
  READY: '已就绪',
  NEEDS_REVIEW: '待确认',
  PARTIAL: '部分可用',
  NONE: '无资源',

  // Job
  PENDING: '排队中',
  RUNNING: '进行中',
  PROCESSING: '处理中',
  DONE: '已完成',
  COMPLETED: '已完成',
  SUCCESS: '成功',
  FAILED: '失败',
  ERROR: '异常',

  // Match / ingest item
  NO_MATCH: '未命中',
  SKIPPED: '已跳过',
  CREATED: '已创建',
  UPDATED: '已更新',
  RETRIED: '已重试',
}

export function getStatusText(value) {
  const raw = String(value || '').trim()
  if (!raw) return '-'

  const key = raw.toUpperCase()
  return STATUS_TEXT_MAP[key] || raw
}

