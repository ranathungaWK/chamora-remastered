from typing import Any, Dict, List, Optional, Union

from pydantic import BaseModel, Field


class ApplicationMetadata(BaseModel):
    app_id: str
    app_name: str
    domain: str
    environment: str
    user_id: str
    user_name: str
    repo_url: str
    description: Optional[str] = ""


class MetricsData(BaseModel):
    # None means "could not be measured" (source == "unavailable"), never a guess.
    cpu_percent: Optional[float] = None
    memory_percent: Optional[float] = None
    memory_used: Optional[str] = None
    memory_total: Optional[str] = None
    source: str


class ContainerInfo(BaseModel):
    name: str
    image: str
    status: str
    labels: dict = {}
    environment: dict = {}


class TechStackData(BaseModel):
    frontend: str
    backend: str
    database: str
    apis: List[str] = []
    evidence: List[str] = []


class AnomalyData(BaseModel):
    id: Optional[str] = None
    application_id: Optional[str] = None
    anomaly_detected: bool = False
    mode: str = "advisory"
    severity: Optional[str] = None
    summary: Optional[str] = None
    window_timestamp: Optional[str] = None
    score: Optional[float] = None
    root_cause: Optional[str] = None
    # The rule engine stores evidence as a JSON object of measured values.
    evidence: Union[Dict[str, Any], List[str]] = Field(default_factory=dict)
    created_at: Optional[str] = None


class DashboardResponse(BaseModel):
    application: ApplicationMetadata
    metrics: MetricsData
    containers: List[ContainerInfo]
    tech_stack: TechStackData
    anomaly: AnomalyData
