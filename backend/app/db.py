import datetime
import json

from sqlalchemy import (
    Column, Integer, String, Float, Boolean, DateTime, ForeignKey, Text, create_engine,
    inspect, text,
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
    customer_id = Column(String, nullable=True)  # the enterprise customer this asset belongs to --
    # also doubles as the tenant-scoping key (app/tenant_scope.py): a partner account only ever
    # sees its own customer_id's devices/incidents; Telstra (admin) sees everything (2026-11-21).
    industry = Column(String, nullable=True)  # e.g. "cold-chain-logistics", "utilities-water" -- for
    # fleet-level filtering once there are many customers across many sectors, not itself a access
    # control boundary (customer_id is).
    vendor = Column(String, nullable=True)  # the platform/data-source this asset's telemetry actually
    # comes through in the real world (Cisco Jasper, Fleet Complete, a customer's own IoT platform,
    # etc. -- see Telstra SharePoint brief §5.3) -- informational/filterable, not itself load-bearing
    # in the triage engine.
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

    # Continuum's own memory of this device's last Telstra Location Retrieval reading --
    # CAMARA's Location Retrieval has no history of its own, it's a single current snapshot
    # per call, so "has this device moved since last time" only exists if Continuum stores
    # and updates this itself (see scenario_player.py's `S`/stationary derivation). Only
    # meaningful for mobility_type="fixed" devices -- see that derivation for why.
    last_known_lat = Column(Float, nullable=True)
    last_known_lon = Column(Float, nullable=True)
    last_known_radius_m = Column(Float, nullable=True)
    last_known_at = Column(DateTime, nullable=True)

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
    # Which self-serve login (Login.jsx's "dNNN" id) created this incident, or NULL for
    # anything raised by the literal Admin/NationalFreight logins or the self-test suite
    # (2026-11-25 feature request: "multiple users can try the application simultaneously
    # ... incidents raised ... should be independent of other users"). Distinct from
    # `Device.customer_id`/tenant scoping -- a dNNN login sees every tenant's DEVICES (full
    # Admin-style visibility), but only its OWN incidents/actions, so two people trying the
    # app at once never see each other's clicks. See app/tenant_scope.py's current_owner.
    owner = Column(String, nullable=True, index=True)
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
    id = Column(Integer, primary_key=True, autoincrement=True)
    # NULL = the one shared row every Admin/NationalFreight login reads/writes (formerly
    # the sole singleton, id=1) -- a non-NULL value is one self-serve dNNN login's OWN copy
    # of the decision rubric (2026-11-25: "configuration settings ... should be independent
    # of other users"), looked up by this column, not by a fixed id, since there can now be
    # many rows. Not declared `unique=True` so the lightweight auto-migration in
    # `_add_missing_columns` (a plain ADD COLUMN) can add it to an existing table --
    # uniqueness is enforced at the application layer (weights_config.py always looks up
    # by owner before deciding insert-vs-update, never blind-inserts a second row for one).
    owner = Column(String, nullable=True, index=True)
    config_json = Column(Text)


class AlertDismissal(Base):
    """Which Alerts a login has cleared (2026-11-28 feature request: a device whose status
    just got worse -- impacted by an outage, or otherwise degraded -- but has no action
    currently pending-approval has nothing else surfacing it: it's not in Action Register
    (nothing to decide) and easy to miss in the Dashboard's aggregate stats. The Alerts page
    lists exactly these, and a cleared one needs to STAY cleared across a refresh/tab-switch,
    so it's persisted here rather than only in frontend state -- but clearing an alert never
    touches the underlying incident, so this is purely a per-login "seen it" marker, not a
    real state change (contrast with resolve_incident, which IS one).

    Scoped by `owner` the same way WeightConfig is (NULL = the one shared Admin/
    NationalFreight view; a self-serve dNNN login gets its own independent set) -- clearing
    an alert under one login should never hide it from another login looking at the same
    shared device fleet."""
    __tablename__ = "alert_dismissals"
    id = Column(Integer, primary_key=True, autoincrement=True)
    incident_id = Column(Integer, ForeignKey("incidents.id"), index=True)
    owner = Column(String, nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)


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
    _add_missing_columns()


def _add_missing_columns():
    """Lightweight auto-migration. This is a hackathon POC with no migration tool
    (no Alembic) and no real user data to protect yet -- `create_all()` only creates
    tables that don't exist, it never alters an existing table's columns, so a DB file
    created before a model gained a new field (e.g. Device.last_known_lat/lon/radius_m/at,
    §16.9) breaks every query that touches it with a raw 'no such column' SQLite error
    at request time instead of failing fast at startup. §16.9/§16.10 both noted this as
    an open risk and told people to delete continuum.db by hand after pulling a schema
    change -- which doesn't work for a docker volume nobody remembers to touch. This
    walks every mapped table that already exists, finds columns the live DB is missing,
    and ADD COLUMNs them (always nullable, so this is a safe additive-only operation,
    never a drop/rename/type-change) -- enough to stop this specific recurring failure,
    not a substitute for real migrations once there's real data to preserve across a
    genuinely incompatible change."""
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if table.name not in existing_tables:
                continue  # brand new table, create_all() just built it with every column
            existing_columns = {c["name"] for c in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in existing_columns:
                    continue
                col_type = column.type.compile(engine.dialect)
                conn.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {col_type}'))


def get_session():
    return SessionLocal()
