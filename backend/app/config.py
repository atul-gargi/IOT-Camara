import os
from dotenv import load_dotenv

load_dotenv()

USE_LIVE_TELSTRA = os.getenv("USE_LIVE_TELSTRA", "false").lower() == "true"
AUTO_REMEDIATION_ENABLED = os.getenv("AUTO_REMEDIATION_ENABLED", "true").lower() == "true"

TELSTRA_BASE_URL = os.getenv(
    "TELSTRA_BASE_URL",
    "https://sandbox.telstra.com/mobility/products-api",
)
TELSTRA_CLIENT_ID = os.getenv("TELSTRA_CLIENT_ID", "")
TELSTRA_CLIENT_SECRET = os.getenv("TELSTRA_CLIENT_SECRET", "")

DB_PATH = os.getenv("DB_PATH", "continuum.db")
SCENARIOS_DIR = os.getenv("SCENARIOS_DIR", "scenarios")
JOURNEYS_DIR = os.getenv("JOURNEYS_DIR", "journeys")
