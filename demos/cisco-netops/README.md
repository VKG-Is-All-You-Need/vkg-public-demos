# VKG × Cisco Dual-Link NetOps & Dynamic Ontology (`demos/cisco-netops`)

Interactive 3D **Virtual Knowledge Graph (VKG)** and **Dynamic Ontology** demonstration comparing a **Traditional AI Agent** against **Dynamic Ontology (OWL 2 RL) + Batfish + Agent** on a five-router native Cisco IOS enterprise dual-link topology.

## Scenario Overview

- **Task**: Block external partner access to core databases while guaranteeing zero downtime for the public portal and online payment business chain.
- **Topology**: Five native Cisco IOS routers (`PARTNER`, `EDGE-PRIMARY`, `WAN-BACKUP`, `CORE-OFFICE`, `DC-GW`) and three core assets (`Portal Web`, `Core Database`, `Risk Control Cache`).
- **Hidden Risk**: `EDGE-PRIMARY` enforces an inbound ACL on active traffic, while idle backup router `WAN-BACKUP` is missing an ACL. On N-1 failover, partner traffic bypasses directly to the core databases.
- **Comparison**:
  - **Traditional AI Agent (`Batfish 2/3`)**: Inspects active configs only, returns raw CLI snippets, and misses idle `WAN-BACKUP`.
  - **Dynamic Ontology + Batfish + Agent (`Batfish 3/3`)**: Uses OWL existential axiom `∃peersWithExternal ⊑ :SecurityBoundary` to classify `WAN-BACKUP`, invokes constrained `act:HardenSecurityBoundary`, verifies Normal + N-1 states, and applies compiled Cisco ACLs live in the 3D sandbox.

## Local Quickstart

```bash
# From the repository root
npm install
npm run dev -w demos/cisco-netops/web
```

## Build & Verify

```bash
npm run typecheck
npm test
npm run build -w demos/cisco-netops/web
npm run build:site
npm run verify:hygiene
```
