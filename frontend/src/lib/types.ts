export interface User {
  id: number
  username: string
  email: string
}

export interface Endpoint {
  id: number
  application_id: number
  target_name: string
  container_name: string
}

export interface Application {
  id: number
  name: string
  description: string | null
  github_repo: string | null
  grafana_url: string | null
  victoria_metrics_url: string | null
  health_endpoint: string | null
  endpoints: Endpoint[]
}

export interface ApplicationCreate {
  name: string
  description?: string | null
  github_repo?: string | null
  grafana_url?: string | null
  victoria_metrics_url?: string | null
  health_endpoint?: string | null
  endpoints: { target_name: string; container_name: string }[]
}

export type Severity = 'CRITICAL' | 'WARNING'

export interface AnomalyFlag {
  id: string
  application_id: number
  config_id: number
  window_timestamp: string
  score: number
  severity: Severity | string
  root_cause: string | null
  evidence: Record<string, unknown>
  created_at: string
}

export interface AnomalyList {
  total: number
  items: AnomalyFlag[]
}

export interface AnomalyCounts {
  total: number
  CRITICAL?: number
  WARNING?: number
  [k: string]: number | undefined
}

export interface ThresholdFields {
  latency_threshold: number
  error_rate_threshold: number
  failure_streak_limit: number
  cpu_usage_threshold: number
  memory_pressure_threshold: number
  disk_io_threshold: number
  cpu_node_ratio_threshold: number
}

export interface AnomalyConfig extends ThresholdFields {
  id: number
  endpoint_id: number
  is_active: boolean
  ml_inference_need: boolean
  created_at: string
}

export interface AnomalyConfigSummary extends ThresholdFields {
  config_id: number
  endpoint_id: number
  endpoint_name: string
  container_name: string
  is_active: boolean
  ml_inference_need: boolean
  created_at: string
  anomaly_count: number
}

export interface MLModelMetric {
  id: string
  config_id: number
  model_version: string
  recall_score: number
  precision_score: number
  accuracy_score: number
  f1_score: number
  evaluation_type: string
  is_promoted: boolean
  created_at: string
}

export interface TestScript {
  id: number
  script_name: string
  application_id: number
  storage_path: string
}

export interface TestRun {
  id: number
  test_script_id: number
  status: string
  start_time: string
  end_time: string | null
  result_file_path: string | null
}

export interface TestCycle {
  id: number
  test_script_id: number
  script_name: string | null
  application_id: number | null
  status: string
  start_time: string
  end_time: string | null
  duration_seconds: number | null
  result_file_path: string | null
}

export interface DocumentItem {
  id: number
  file_name: string
  application_id: number
  storage_path: string
}

export interface ChatResponse {
  answer: string
  mode: string
  sources: string[]
}

export interface Dashboard {
  application: {
    app_id: string
    app_name: string
    domain: string
    environment: string
    repo_url: string
    description?: string | null
  }
  metrics: {
    cpu_percent: number | null
    memory_percent: number | null
    memory_used: string | null
    memory_total: string | null
    source: string
  }
  containers: { name: string; image: string; status: string }[]
  tech_stack: { frontend: string; backend: string; database: string; apis: string[]; evidence: string[] }
  anomaly: {
    anomaly_detected: boolean
    severity: string | null
    summary: string | null
    window_timestamp: string | null
    score: number | null
    root_cause: string | null
  }
}

export interface Recommendation {
  title: string
  priority: string
  observation: string
  likely_cause: string
  actions: string[]
  addresses: string
}

export interface RecommendationsResponse {
  recommendations: Recommendation[]
  source: string
}

export interface RCAResult {
  id: string
  root_cause: string
  confidence: number
  affected_component: string
  evidence: string
  reasoning: string
  recommended_actions: string[]
  anomalies_detected: string[]
  correlations: Record<string, boolean>
  metrics_summary: Record<string, number>
  analysis_source: string
  ml_severity: string
  ml_root_cause: string
  created_at: string
}

export interface CatalogMetric {
  key: string
  label?: string
  display_name?: string
  name?: string
  unit?: string | null
  category: string
  source?: string
  higher_is_worse?: boolean
}

export interface Catalog {
  application_id: number
  total: number
  categories: string[]
  metrics: CatalogMetric[]
}

export interface Comparison {
  cycle_id: number
  diff: number | null
  pct_change: number | null
  classification: 'regressed' | 'improved' | 'unchanged' | null
  baseline_was_zero: boolean
}

export interface AxisBlock {
  values: { cycle_id: number; value: number | null }[]
  comparisons: Comparison[]
  threshold_check: null | {
    value: number | null
    classification: 'violated' | 'ok' | 'no_threshold' | 'no_data'
    violation: null | { kind: string; limit: number; exceeded_by: number; exceeded_by_pct: number | null }
  }
  significance: { score: number; rank: number | null }
  comparable: boolean
}

export interface MetricResult extends Partial<AxisBlock> {
  unit?: string | null
  category?: string
  higher_is_worse?: boolean
  aggregation?: string
  label?: string
  display_name?: string
  scoped_to_endpoints?: boolean
  by_endpoint?: Record<string, AxisBlock>
}

export interface CompareResponse {
  cycles: { cycle_id: number; start_time: string | null; end_time: string | null; duration_seconds: number | null }[]
  baseline_cycle_id: number
  group_by_endpoint: boolean
  mode: string
  metrics: Record<string, MetricResult>
  regression_count: number
  improvement_count: number
  unchanged_count: number
  violation_count: number
  missing_metric_keys: string[]
  regression_threshold_pct: number
  summary?: { summary: string; source: string; model?: string | null; error?: string | null }
}
