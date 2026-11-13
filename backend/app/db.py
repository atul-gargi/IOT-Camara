import datetime
import json

from sqlalchemy import (
    Column, Integer, String, Float, Boolean, DateTime, ForeignKey, Text, create_engine
)
from sqlalchemy.orm import declarative_base, sessionmaker, relationship

from app.config import DB_PATH

engine = create_engine(f"sqlite:///{DB_PATH}", connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()


class Device(Base):
    __tablename__ = "devices"
    iccid = Column(String, primary_key=True)
    msisdn = Column(String, index=True)
    session_ip = Column(String, nullable=True)
    asset_name = Column(String)
    asset_type = Column(String)
    suburb = Column(String)
    state = Column(String)
    postcode = Column(String)
    expected_geofence = Column(Text)  # JSON: {"type": "circle", "lat":.., "lon":.., "radius_m":..}
    criticality_tier = Column(String, default="standard")  # "standard" | "safety-critical"
    # "fixed" = a geo-fenced, permanently-sited asset (depot sensor, pump, generator) --
    # expected_geofence is a tight radius around its one true location, so any overlap/
    # disagreement signal computed against it is a strong signal. "mobile" = a vehicle
    # (truck) whose expected_geofence is only its registered home depot/route radius, not
    # its live position -- an overlap miss against that geofence is much weaker evidence
    # on its own than it would be for a fixed asset.
    mobility_type = Column(String, default="fixed")  # "fixed" | "mobile"

    def geofence(self):
        return json.loads(self.expected_geofence)


class Incident(Base):
    __tablename__ = "incidents"
    id = Column(Integer, primary_key=True, autoincrement=True)
    device_iccid = Column(String, ForeignKey("devices.iccid"), nullable=True)  # null => group/parent incident
    group_incident_id = Column(Integer, ForeignKey("incidents.id"), nullable=True)
    scenario = Column(String)
    classification = Column(String)
    confidence_score = Column(Float)
    corroboration_count = Column(Integer, default=0)
    planned = Column(Boolean, default=False)
    status = Column(String, default="classified")  # classified|suppressed|escalated|active|pending-approval|resolved
    # Stable key for the §15.4 idempotency guard: "device:<iccid>" for a device-level incident,
    # "group:<sorted iccids>" for a correlated parent. A prior version keyed idempotency on
    # incident_id, which is unique per row by construction -- every scenario run creates fresh
    # incidents, so the guard could never actually find a match (Opus review finding M10).
    idempotency_key = Column(String, nullable=True, index=True)
    evidence_json = Column(Text)  # dict of raw signals + all hypothesis scores
    created_at = Column(DateTime, default=datetime.datetime.utcnow)
    resolved_at = Column(DateTime, nullable=True)
    # Persisted downtime, not just computed-and-returned-then-lost (FR-10 / Opus review M11a).
    downtime_seconds = Column(Float, nullable=True)
    resolved_by = Column(String, nullable=True)  # "auto" (scenario-scripted restoration) or an operator name

    device = relationship("Device")
    actions = relationship("Action", back_populates="incident")

    def evidence(self):
        return json.loads(self.evidence_json) if self.evidence_json else {}


class Action(Base):
    __tablename__ = "actions"
    id = Column(Integer, primary_key=True, autoincrement=True)
    incident_id = Column(Integer, ForeignKey("incidents.id"))
    action_type = Column(String)  # suppress|dispatch_technician|suspend_sim|hold_for_review|contingency_escalation
    status = Column(String, default="executed")  # pending-approval|executed|overridden|duplicate_suppressed|rejected
    reason = Column(Text)
    operator = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    incident = relationship("Incident", back_populates="actions")


class WeightConfig(Base):
    __tablename__ = "weight_config"
    id = Column(Integer, primary_key=True)  # singleton row, id=1
    config_json = Column(Text)


class AuditLog(Base):
    __tablename__ = "audit_log"
    id = Column(Integer, primary_key=True, autoincrement=True)
    incident_id = Column(Integer, ForeignKey("incidents.id"), nullable=True)
    action_id = Column(Integer, ForeignKey("actions.id"), nullable=True)
    event_type = Column(String)
    detail_json = Column(Text)
    timestamp = Column(DateTime, default=datetime.datetime.utcnow)


def init_db():
    Base.metadata.create_all(engine)


def get_session():
    return SessionLocal()
