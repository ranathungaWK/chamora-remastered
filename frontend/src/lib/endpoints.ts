import { request } from './api'
import type {
  AnomalyConfig,
  AnomalyConfigSummary,
  AnomalyCounts,
  AnomalyFlag,
  AnomalyList,
  Application,
  ApplicationCreate,
  Catalog,
  ChatResponse,
  CompareResponse,
  Dashboard,
  DocumentItem,
  Endpoint,
  MLModelMetric,
  RCAResult,
  RecommendationsResponse,
  TestCycle,
  TestRun,
  TestScript,
  ThresholdFields,
  User,
} from './types'

const tz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export const api = {
  // auth
  login: (email: string, password: string) =>
    request<{ access_token: string }>('/auth/login', { body: { email, password, timezone: tz() } }),
  signup: (full_name: string, email: string, password: string) =>
    request<{ access_token: string }>('/auth/signup', { body: { full_name, email, password, timezone: tz() } }),
  me: () => request<User>('/auth/me'),

  // applications
  apps: () => request<Application[]>('/application/me'),
  app: (id: number) => request<Application>(`/application/${id}`),
  createApp: (body: ApplicationCreate) => request<Application>('/application/register', { body }),
  healthCheck: (id: number) => request<{ status: string }>(`/application/${id}/health-check`),
  monitoringStatus: (id: number) => request<{ status: string; message: string }>(`/application/${id}/monitoring-status`),
  updateAppField: (id: number, field: 'victoria-metrics' | 'grafana' | 'github-repo' | 'health-endpoint', value: string) => {
    const key = { 'victoria-metrics': 'victoria_metrics_url', grafana: 'grafana_url', 'github-repo': 'github_repo', 'health-endpoint': 'health_endpoint' }[field]
    return request<Application>(`/application/${id}/${field}`, { method: 'PUT', body: { [key]: value } })
  },
  endpoints: (id: number) => request<Endpoint[]>(`/application/${id}/endpoints`),
  addEndpoint: (id: number, body: { target_name: string; container_name: string }) =>
    request<Endpoint>(`/application/${id}/endpoints`, { body }),
  updateEndpoint: (id: number, eid: number, body: { target_name: string; container_name: string }) =>
    request<Endpoint>(`/application/${id}/endpoints/${eid}`, { method: 'PUT', body }),
  deleteEndpoint: (id: number, eid: number) => request<void>(`/application/${id}/endpoints/${eid}`, { method: 'DELETE' }),

  // detection configs
  configSummary: (appId: number) => request<AnomalyConfigSummary[]>(`/anomaly-configs/application/${appId}/summary`),
  createConfig: (body: Partial<ThresholdFields> & { endpoint_id: number; is_active?: boolean }) =>
    request<AnomalyConfig>('/anomaly-configs/', { body }),
  updateConfig: (endpointId: number, body: Partial<ThresholdFields> & { is_active?: boolean }) =>
    request<AnomalyConfig>(`/anomaly-configs/endpoint/${endpointId}`, { method: 'PATCH', body }),
  deleteConfig: (endpointId: number) => request<void>(`/anomaly-configs/endpoint/${endpointId}`, { method: 'DELETE' }),
  toggleMl: (configId: number) => request<AnomalyConfig>(`/anomaly-configs/${configId}/ml-need/toggle`, { method: 'POST' }),
  models: (configId: number) => request<MLModelMetric[]>(`/anomaly-configs/${configId}/models`),

  // anomalies
  anomalies: (
    appId: number,
    q: { sort_by?: string; order?: string; severity?: string; config_id?: number; date_from?: string; date_to?: string; limit?: number; offset?: number },
  ) => request<AnomalyList>(`/anomaly-flags/application/${appId}`, { query: q }),
  anomalyCounts: (appId: number, q: { date_from?: string; date_to?: string } = {}) =>
    request<AnomalyCounts>(`/anomaly-flags/application/${appId}/counts`, { query: q }),
  acknowledge: (id: string) => request<unknown>(`/anomaly-flags/${id}/acknowledge`, { method: 'DELETE' }),
  acknowledgeAll: (appId: number, severity?: string, configId?: number) =>
    request<unknown>(`/anomaly-flags/application/${appId}/acknowledge-all`, { method: 'DELETE', query: { severity, config_id: configId } }),

  // root cause analysis
  analyze: (a: AnomalyFlag) =>
    request<RCAResult>('/analyze', {
      body: {
        record: {
          id: a.id,
          application_id: a.application_id,
          config_id: a.config_id,
          window_timestamp: a.window_timestamp,
          anomaly_score: a.score,
          severity: a.severity,
          root_cause: a.root_cause,
          evidence: a.evidence ?? {},
        },
      },
    }),

  // load tests
  scripts: (appId: number) => request<TestScript[]>(`/k6/applications/${appId}/scripts`),
  uploadScript: (appId: number, file: File) => {
    const form = new FormData()
    form.append('file', file)
    return request<TestScript>(`/k6/applications/${appId}/scripts/upload`, { form })
  },
  scriptHistory: (scriptId: number) => request<TestRun[]>(`/k6/scripts/${scriptId}/history`),
  runScript: (scriptId: number) => request<TestRun>(`/k6/scripts/${scriptId}/run`, { method: 'POST' }),
  downloadResult: (scriptId: number) => request<Response>(`/k6/scripts/${scriptId}/result/download`, { raw: true }),

  // test cycles
  cycles: (appId: number) => request<TestCycle[]>('/test-cycles', { query: { application_id: appId } }),
  startCycle: (test_script_id: number) => request<TestCycle>('/test-cycles/start', { body: { test_script_id } }),
  endCycle: (cycleId: number, status: 'passed' | 'failed' | 'aborted') => {
    const form = new FormData()
    form.append('status', status)
    return request<TestCycle>(`/test-cycles/${cycleId}/end`, { method: 'PATCH', form })
  },

  // comparison service
  catalog: (appId: number) => request<Catalog>('/metric-catalog', { base: 'compare', query: { application_id: appId } }),
  compare: (body: {
    cycle_ids: number[]
    endpoint_ids: number[]
    metric_keys?: string[]
    baseline_cycle_id?: number
    group_by_endpoint?: boolean
    regression_threshold_pct?: number
    include_summary?: boolean
  }) => request<CompareResponse>('/compare', { base: 'compare', body }),

  // documents
  documents: (appId: number) => request<DocumentItem[]>(`/documents/${appId}`),
  uploadDocument: (appId: number, file: File) => {
    const form = new FormData()
    form.append('application_id', String(appId))
    form.append('file', file)
    return request<DocumentItem>('/documents/', { form })
  },
  deleteDocument: (id: number) => request<void>(`/documents/${id}`, { method: 'DELETE' }),

  // assistant, dashboard, report
  chat: (appId: number, question: string) => request<ChatResponse>('/chatbot', { body: { app_id: String(appId), question } }),
  dashboard: (appId: number) => request<Dashboard>(`/dashboard/${appId}`),
  recommendations: (appId: number, findings: Record<string, unknown>) =>
    request<RecommendationsResponse>(`/reports/${appId}/recommendations`, { body: findings }),
}
