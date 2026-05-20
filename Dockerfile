# ════════════════════════════════════════════════════════════════
# BlueOS Custom Map Extension
# Dockerfile — follows BlueOS Extension specification
#
# Multi-architecture support:
#   linux/amd64    — x86-64 developer machines / BlueOS on x86
#   linux/arm64/v8 — Raspberry Pi 4 & Pi 5 (native arm64)
#   linux/arm/v7   — Raspberry Pi 3 and earlier (armv7)
#
# Built with GitHub Actions using docker/build-push-action +
# docker/setup-qemu-action for cross-compilation.
# ════════════════════════════════════════════════════════════════

# python:3.11-slim is available for amd64, arm64/v8, and arm/v7
# on Docker Hub — no manual platform switching required.
FROM python:3.11-slim

# ── BlueOS Required Metadata Labels ─────────────────────────────
LABEL version="1.0.0"

# permissions — tells BlueOS how to run the container:
#   ExposedPorts   : declare port 80 so BlueOS knows what to probe
#   PortBindings   : empty HostPort = BlueOS assigns a free port
#   ExtraHosts     : lets the container reach BlueOS APIs via
#                    host.docker.internal (required when NOT using
#                    --network host)
#   Binds          : persist map data across restarts
LABEL permissions='\
  {\
  "ExposedPorts": {\
  "80/tcp": {}\
  },\
  "HostConfig": {\
  "ExtraHosts": ["host.docker.internal:host-gateway"],\
  "Binds": [\
  "/usr/blueos/extensions/custom-map:/app/data"\
  ],\
  "PortBindings": {\
  "80/tcp": [\
  {\
  "HostPort": ""\
  }\
  ]\
  }\
  }\
  }'

LABEL authors='[\
  {\
  "name": "Haresh",\
  "email": "hareesh7737@email.com"\
  }\
  ]'

LABEL company='{\
  "about": "Custom map integration for BlueOS ROV operations",\
  "name": "Unknown",\
  "email": "support@yourorg.com"\
  }'

LABEL readme="https://raw.githubusercontent.com/Hareshku/blueos-custom-map-extension/{tag}/README.md"

LABEL links='{\
  "website": "https://bluerobotics.com",\
  "github": "https://github.com/Hareshku/blueos-custom-map-extension",\
  "support": "mailto:support@yourorg.com"\
  }'

LABEL type="tool"

LABEL tags='[\
  "mapping",\
  "navigation",\
  "positioning",\
  "custom-map",\
  "tile-server",\
  "wms"\
  ]'

# ── System Dependencies ──────────────────────────────────────────
# curl is needed for the HEALTHCHECK and manual debugging inside
# the container (docker exec -it <name> curl localhost/register_service)
RUN apt-get update && apt-get install -y --no-install-recommends \
  curl \
  && rm -rf /var/lib/apt/lists/*

# ── App Directory ────────────────────────────────────────────────
WORKDIR /app

# ── Python Dependencies ──────────────────────────────────────────
# Copy requirements first so Docker layer cache is reused on
# code-only changes (avoids re-installing packages every build)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# ── Application Files ────────────────────────────────────────────
COPY app/ /app/

# ── Data Directory ───────────────────────────────────────────────
# Created here as a fallback when the Binds mount is absent
# (e.g. during local dev without the BlueOS volume mapping)
RUN mkdir -p /app/data

# ── Expose HTTP Port ─────────────────────────────────────────────
# BlueOS dynamically maps this to a free host port via PortBindings.
# It then probes http://<host>:<mapped_port>/register_service to
# detect and register the extension in its sidebar.
EXPOSE 80

# ── Health Check ─────────────────────────────────────────────────
# BlueOS and Docker both use this to determine if the container is
# healthy.  Probing /register_service is the most meaningful check
# because that is exactly what BlueOS itself probes.
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD curl -f http://localhost/register_service || exit 1

# ── Start ────────────────────────────────────────────────────────
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "80", "--log-level", "info"]
