from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from services.common.security import UnsafeURLError, normalize_http_url

# Endpoint/container names are interpolated into PromQL label matchers by the
# metrics retriever, so they are restricted to a conservative character set.
_NAME_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_.:/\- ]*$"


def _clean_url(value: Optional[str]) -> Optional[str]:
    try:
        return normalize_http_url(value)
    except UnsafeURLError as exc:
        raise ValueError(str(exc)) from exc


class EndpointCreate(BaseModel):
    target_name: str = Field(..., min_length=1, max_length=255, pattern=_NAME_PATTERN)
    container_name: str = Field(..., min_length=1, max_length=255, pattern=_NAME_PATTERN)


class EndpointResponse(BaseModel):
    id: int
    application_id: int
    target_name: str
    container_name: str

    model_config = ConfigDict(from_attributes=True)


class ApplicationCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = Field(default=None, max_length=5000)
    github_repo: Optional[str] = Field(default=None, max_length=500)
    grafana_url: Optional[str] = Field(default=None, max_length=500)
    victoria_metrics_url: Optional[str] = Field(default=None, max_length=500)
    health_endpoint: Optional[str] = Field(default=None, max_length=500)
    endpoints: List[EndpointCreate] = Field(default_factory=list, max_length=100)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name must not be blank")
        return v

    @field_validator("victoria_metrics_url", "health_endpoint", "grafana_url", "github_repo")
    @classmethod
    def _validate_urls(cls, v: Optional[str]) -> Optional[str]:
        return _clean_url(v)

    @model_validator(mode="after")
    def _unique_endpoints(self) -> "ApplicationCreate":
        seen = set()
        for ep in self.endpoints:
            key = (ep.target_name.strip().lower(), ep.container_name.strip().lower())
            if key in seen:
                raise ValueError(f"Endpoint {ep.target_name} / {ep.container_name} is listed twice")
            seen.add(key)
        return self


class EndpointUpdate(EndpointCreate):
    pass


class VictoriaMetricsUpdate(BaseModel):
    victoria_metrics_url: str = Field(..., max_length=500)

    @field_validator("victoria_metrics_url")
    @classmethod
    def _validate(cls, v: str) -> Optional[str]:
        return _clean_url(v)


class GrafanaUpdate(BaseModel):
    grafana_url: str = Field(..., max_length=500)

    @field_validator("grafana_url")
    @classmethod
    def _validate(cls, v: str) -> Optional[str]:
        return _clean_url(v)


class GithubRepoUpdate(BaseModel):
    github_repo: str = Field(..., max_length=500)

    @field_validator("github_repo")
    @classmethod
    def _validate(cls, v: str) -> Optional[str]:
        return _clean_url(v)


class HealthEndpointUpdate(BaseModel):
    health_endpoint: str = Field(..., max_length=500)

    @field_validator("health_endpoint")
    @classmethod
    def _validate(cls, v: str) -> Optional[str]:
        return _clean_url(v)


class ApplicationResponse(BaseModel):
    id: int
    name: str
    description: Optional[str]
    github_repo: Optional[str]
    grafana_url: Optional[str]
    victoria_metrics_url: Optional[str]
    health_endpoint: Optional[str] = None
    endpoints: List[EndpointResponse] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)
