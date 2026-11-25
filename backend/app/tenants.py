"""Partner-account tenant registry (2026-11-21).

This is a deliberately lightweight stand-in for real multi-tenant auth: there is no
login, no password, no session token -- the frontend just sends an `X-Tenant` header
naming which partner it's "acting as" (see app/tenant_scope.py), and every list endpoint
scopes its query to that tenant's own `customer_id`. Telstra (admin) sends no header, or
"ADMIN", and sees every tenant's devices/incidents/audit entries unfiltered.

This is fine for a hackathon demo where nobody is actually trying to impersonate another
tenant, but it is NOT a security boundary against a hostile client -- anyone can set
their own X-Tenant header to anything. A real partner-account feature needs actual
authentication (so a tenant identity can't just be claimed by the client) in front of
this same scoping logic -- tracked as a known gap, not hidden (see README.md's "Not yet
done").

`customer_id` is the join key shared with Device.customer_id/seed_data.py -- this module
only adds a human-readable name/industry for the tenant-switcher UI, nothing load-bearing.
"""

TENANTS = {
    "CUST-COLDCHAIN-01": {"name": "Cold-Chain Logistics Co", "industry": "cold-chain-logistics"},
    "CUST-LOGISTICS-07": {"name": "National Freight & Logistics", "industry": "freight-logistics"},
    "CUST-FIELDSVC-02": {"name": "Field Service Solutions", "industry": "field-services"},
    "CUST-WATERCORP-03": {"name": "Regional Water Authority", "industry": "utilities-water"},
    "CUST-UTILITIES-05": {"name": "Power & Utilities Co", "industry": "utilities-power"},
    "CUST-PHARMA-06": {"name": "Pharma Cold-Chain Distribution", "industry": "pharma-cold-chain"},
    "CUST-ROADSIDE-08": {"name": "State Roads & Traffic Authority", "industry": "roadside-its"},
    "CUST-MINING-09": {"name": "Outback Mining Co", "industry": "mining"},
    "CUST-MANUFACTURING-10": {"name": "National Manufacturing Group", "industry": "manufacturing"},
    "CUST-HEALTHCARE-11": {"name": "Regional Health Network", "industry": "healthcare"},
}


def list_tenants() -> list[dict]:
    return [
        {"id": customer_id, "name": info["name"], "industry": info["industry"]}
        for customer_id, info in TENANTS.items()
    ]
