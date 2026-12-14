"""Strict Pydantic v2 request/response schemas for the Water VKG Dynamic Ontology API."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class BurstInjectRequest(BaseModel):
    pipe_id: str = Field(default="P-21", description="Pipe ID to inject burst leak on")
    leak_emitter: float = Field(default=0.04, gt=0.001, le=0.25, description="EPANET orifice emitter coefficient")
    actor: str = Field(default="operator:drill")


class GeoSparqlQueryRequest(BaseModel):
    query_id: str | None = Field(default=None, description="Preset query ID if running a curated query")
    sparql: str | None = Field(default=None, description="Custom SPARQL query string (optional if query_id provided)")


class CloseValvesActionRequest(BaseModel):
    valve_ids: list[str] = Field(min_length=1, description="List of valve IDs to close/open")
    target_status: Literal["CLOSED", "OPEN"] = Field(default="CLOSED")
    actor: str = Field(default="operator:dispatch")


class PumpBoostActionRequest(BaseModel):
    pump_id: str = Field(default="PUMP-9")
    speed_multiplier: float = Field(ge=0.0, le=2.0, description="Proposed pump speed multiplier (SHACL max 1.35)")
    actor: str = Field(default="operator:dispatch")


class DispatchCrewActionRequest(BaseModel):
    crew_id: str = Field(description="Municipal repair crew ID")
    summary: str = Field(default="爆管应急抢修现场处置")
    actor: str = Field(default="operator:dispatch")


class EmergencyBundleActionRequest(BaseModel):
    valve_ids: list[str] = Field(default_factory=list)
    valve_target_status: Literal["CLOSED", "OPEN"] = Field(default="CLOSED")
    pump_id: str | None = Field(default="PUMP-9")
    pump_speed_multiplier: float | None = Field(default=None, ge=0.0, le=2.0)
    crew_id: str | None = Field(default=None)
    work_order_summary: str | None = Field(default=None)
    actor: str = Field(default="operator:dispatch")


class RollbackRequest(BaseModel):
    actor: str = Field(default="operator:rollback")


class EvolveVersionRequest(BaseModel):
    version: Literal["v1.0", "v1.1"] = Field(default="v1.1")


class DemoResetRequest(BaseModel):
    target_version: Literal["v1.0", "v1.1"] | None = Field(
        default="v1.0",
        description="Optional semantic version to ensure active (default v1.0; null preserves current)",
    )
    actor: str = Field(default="operator:demo_reset")
