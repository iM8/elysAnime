import { http, setAccessToken } from './http'

export async function login(account, password) {
  const { data } = await http.post('/auth/login', { account, password })
  setAccessToken(data.accessToken)
  return data
}

export async function logout() {
  try {
    await http.post('/auth/logout')
  } finally {
    setAccessToken('')
  }
}

export async function fetchMe() {
  const { data } = await http.get('/auth/me')
  return data.user
}

export async function fetchOverviewStats() {
  const { data } = await http.get('/stats/overview')
  return data
}

export async function fetchResourceApis(params = {}) {
  const { data } = await http.get('/resource-apis', { params })
  return data
}

export async function createResourceApi(payload) {
  const { data } = await http.post('/resource-apis', payload)
  return data
}

export async function updateResourceApi(id, payload) {
  const { data } = await http.put(`/resource-apis/${id}`, payload)
  return data
}

export async function toggleResourceApi(id, enabled) {
  const { data } = await http.patch(`/resource-apis/${id}/status`, { enabled })
  return data
}

export async function testResourceApi(id, payload = {}) {
  const { data } = await http.post(`/resource-apis/${id}/test`, payload)
  return data
}

export async function fetchContentList(params = {}) {
  const { data } = await http.get('/content', { params })
  return data
}

export async function fetchContentDetail(id) {
  const { data } = await http.get(`/content/${id}`)
  return data
}

export async function fetchContentResourceRoutes(id) {
  const { data } = await http.get(`/content/${id}/resource-routes`)
  return data
}

export async function deleteContentResourceRoutesByApi(id, apiId) {
  const { data } = await http.delete(`/content/${id}/resource-routes/${apiId}`)
  return data
}

export async function ingestBangumi(payload) {
  const { data } = await http.post('/content/ingest/bangumi', payload)
  return data
}

export async function createIngestJob(payload) {
  const { data } = await http.post('/content/ingest-jobs', payload, {
    timeout: 120000,
  })
  return data
}

export async function fetchIngestJobs(params = {}) {
  const { data } = await http.get('/content/ingest-jobs', { params })
  return data
}

export async function fetchContentOpsGuard() {
  const { data } = await http.get('/content/ops-guard')
  return data
}

export async function stopActiveContentJobs(payload = {}) {
  const { data } = await http.post('/content/jobs/stop', payload)
  return data
}

export async function fetchIngestJobDetail(id) {
  const { data } = await http.get(`/content/ingest-jobs/${id}`)
  return data
}

export async function fetchIngestJobItems(id, params = {}) {
  const { data } = await http.get(`/content/ingest-jobs/${id}/items`, { params })
  return data
}

export async function deleteIngestJob(id) {
  const { data } = await http.delete(`/content/ingest-jobs/${id}`)
  return data
}

export async function batchDeleteIngestJobs(ids = []) {
  const { data } = await http.post('/content/ingest-jobs/batch-delete', { ids })
  return data
}

export async function resetContentDomain(confirmText) {
  const { data } = await http.post('/content/reset', { confirmText })
  return data
}

export async function updateContent(id, payload) {
  const { data } = await http.put(`/content/${id}`, payload)
  return data
}

export async function updateContentWorkflow(id, workflowStatus) {
  const { data } = await http.patch(`/content/${id}/workflow`, { workflowStatus })
  return data
}

export async function batchDeleteContent(ids = []) {
  const { data } = await http.post('/content/batch-delete', { ids })
  return data
}

export async function batchMatchResources(ids, apiIds = []) {
  const { data } = await http.post('/content/match-resource/batch', {
    ids,
    apiIds,
  })
  return data
}

export async function matchResourceSingle(contentId, apiIds = []) {
  const { data } = await http.post(`/content/${contentId}/match-resource`, {
    apiIds,
  })
  return data
}

export async function fetchMatchJobs(params = {}) {
  const { data } = await http.get('/resource-match/jobs', { params })
  return data
}

export async function fetchMatchJobDetail(jobId) {
  const { data } = await http.get(`/resource-match/jobs/${jobId}`)
  return data
}

export async function retryMatchJob(jobId) {
  const { data } = await http.post(`/resource-match/jobs/${jobId}/retry`)
  return data
}

export async function manualSearchResourceCandidates(payload = {}) {
  const { data } = await http.post('/resource-match/manual/search', payload, {
    timeout: 180000, // 3 minutes — manual search queries multiple APIs × many keywords
  })
  return data
}

export async function manualBindResourceCandidate(payload = {}) {
  const { data } = await http.post('/resource-match/manual/bind', payload)
  return data
}

export async function fetchReviewQueue(params = {}) {
  const { data } = await http.get('/resource-match/review-queue', { params })
  return data
}

export async function confirmCandidate(id) {
  const { data } = await http.post(`/resource-match/review-queue/${id}/confirm`)
  return data
}

export async function rejectCandidate(id) {
  const { data } = await http.post(`/resource-match/review-queue/${id}/reject`)
  return data
}

export async function fetchColumns() {
  const { data } = await http.get('/columns')
  return data.items || []
}

export async function createColumn(payload) {
  const { data } = await http.post('/columns', payload)
  return data
}

export async function updateColumn(id, payload) {
  const { data } = await http.put(`/columns/${id}`, payload)
  return data
}

export async function assignColumnItems(id, payload) {
  const { data } = await http.post(`/columns/${id}/items/batch-assign`, payload)
  return data
}

export async function reorderColumns(orderedIds) {
  const { data } = await http.put('/columns/reorder', { orderedIds })
  return data
}

export async function deleteColumn(id) {
  const { data } = await http.delete(`/columns/${id}`)
  return data
}

// ── RBAC / User Management ──

export async function fetchUsers(params = {}) {
  const { data } = await http.get('/rbac/users', { params })
  return data
}

export async function createUser(payload) {
  const { data } = await http.post('/rbac/users', payload)
  return data
}

export async function setUserStatus(id, status) {
  const { data } = await http.patch(`/rbac/users/${id}/status`, { status })
  return data
}

export async function updateUserRoles(id, roleCodes) {
  const { data } = await http.put(`/rbac/users/${id}/roles`, { roleCodes })
  return data
}

export async function resetUserPassword(id, newPassword) {
  const { data } = await http.patch(`/rbac/users/${id}/password`, { newPassword })
  return data
}

export async function fetchRolesAndPermissions() {
  const { data } = await http.get('/rbac/roles')
  return data
}

export async function fetchInviteCodes(params = {}) {
  const { data } = await http.get('/auth/invite-codes', { params })
  return data
}

export async function createInviteCode(payload) {
  const { data } = await http.post('/auth/invite-codes', payload)
  return data
}

export async function batchCreateInviteCodes(payload) {
  const { data } = await http.post('/auth/invite-codes/batch', payload)
  return data
}

export async function getUserDetail(id) {
  const { data } = await http.get(`/rbac/users/${id}`)
  return data
}

export async function deleteUserApi(id) {
  const { data } = await http.delete(`/rbac/users/${id}`)
  return data
}
