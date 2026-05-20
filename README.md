# BlueOS Custom Map Extension

A **BlueOS Extension** that lets you integrate custom map sources — XYZ tile servers, WMS, WMTS, and GeoJSON overlays — into your Blue Robotics ROV interface.

---

## Features

| Feature | Details |
|---|---|
| **Multiple map types** | XYZ/TMS tiles, WMS, WMTS, GeoJSON overlays |
| **Live preview** | Preview any map source directly on the map before saving |
| **Persistent storage** | Maps saved to BlueOS filesystem, survive restarts |
| **Toggle layers** | Enable / disable individual map sources |
| **Export / Import** | Backup and share your map sources as JSON |
| **Dark UI** | Matches the BlueOS interface aesthetic |
| **BlueOS sidebar** | Registered via `/register_service` automatically |

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  BlueOS Onboard Computer (Raspberry Pi)                     │
│                                                             │
│  ┌──────────────────────────────────────┐                   │
│  │  Custom Map Extension (Docker)       │                   │
│  │                                      │                   │
│  │  FastAPI Backend  (:80 → mapped)     │                   │
│  │  ├── GET  /register_service  ◄───────┼── BlueOS probes   │
│  │  ├── GET  /                          │   this on startup  │
│  │  └── REST /api/maps  (CRUD)          │                   │
│  │                                      │                   │
│  │  Persistent Data                     │                   │
│  │  └── /usr/blueos/extensions/         │                   │
│  │       custom-map/maps.json           │                   │
│  └──────────────────────────────────────┘                   │
└─────────────────────────────────────────────────────────────┘
         ↑ HTTP
┌────────────────────┐
│  Control Station   │
│  Browser (Leaflet) │
└────────────────────┘
```

---

## File Structure

```
blueos-custom-map-extension/
├── Dockerfile                      # Docker image + all BlueOS metadata labels
├── docker-compose.yml              # Local x86 development & testing
├── requirements.txt                # Python dependencies
├── metadata.json                   # BlueOS Bazaar submission metadata
├── README.md
├── app/
│   ├── main.py                     # FastAPI backend (register_service + REST API)
│   ├── templates/index.html        # Frontend HTML (Leaflet map)
│   └── static/
│       ├── css/style.css           # Dark BlueOS-themed stylesheet
│       └── js/app.js               # Leaflet + API client logic
└── .github/
    └── workflows/
        └── deploy.yml              # CI/CD — builds arm/v7, arm64, amd64
```

---

## Multi-Architecture Support

The extension is built for **all three architectures** BlueOS runs on:

| Architecture | Hardware | How it's built |
|---|---|---|
| `linux/arm/v7` | Raspberry Pi 3, Pi 4 (32-bit mode) | QEMU cross-compilation in GitHub Actions |
| `linux/arm64/v8` | Raspberry Pi 4, Pi 5 (64-bit) | QEMU cross-compilation in GitHub Actions |
| `linux/amd64` | x86-64 developer machines, BlueOS on x86 | Native build |

The GitHub Actions workflow uses the official [`Deploy-BlueOS-Extension`](https://github.com/BlueOS-Community/Deploy-BlueOS-Extension) action which handles QEMU setup, Buildx, and the multi-arch push automatically.

---

## Running Locally on x86 (for Development and Testing)

This directly addresses how to test the extension on an x86 machine before deploying to a Raspberry Pi.

### Prerequisites
- Docker Desktop (or Docker Engine + Compose plugin) installed on your x86 machine

### Run with Docker Compose

```bash
# Clone the repo
git clone https://github.com/YOUR_GITHUB/blueos-custom-map-extension
cd blueos-custom-map-extension

# Build and start the container (maps port 80 → localhost:8000)
docker compose up --build

# Or run detached:
docker compose up --build -d
docker compose logs -f    # tail logs
```

### Verify `register_service` is working

This is the most important check — it's what BlueOS probes to add the extension to its sidebar:

```bash
curl http://localhost:8000/register_service
```

Expected response:
```json
{
  "name": "Custom Map",
  "description": "Integrate and display custom map sources (XYZ, WMS, WMTS, GeoJSON) for ROV navigation.",
  "icon": "mdi-map",
  "company": "Blue Robotics Community",
  "version": "1.0.0",
  "new_page": false,
  "works_in_relative_paths": true,
  "webpage": "https://github.com/BlueOS-Community/blueos-custom-map-extension",
  "api": "/docs"
}
```

### Access the UI and API docs

| URL | What it is |
|---|---|
| http://localhost:8000/ | Map management UI |
| http://localhost:8000/docs | Interactive Swagger API docs |
| http://localhost:8000/register_service | BlueOS registration endpoint |

### Run with plain Docker (no Compose)

```bash
# Build the image locally for x86
docker build -t blueos-custom-map-extension:dev .

# Run it — mirrors what BlueOS does with the permissions label
docker run -d \
  --name custom-map \
  -p 8000:80 \
  -v "$(pwd)/dev-data:/app/data" \
  --add-host host.docker.internal:host-gateway \
  blueos-custom-map-extension:dev

# Verify register_service
curl http://localhost:8000/register_service

# Tail logs
docker logs -f custom-map

# Enter the container for debugging
docker exec -it custom-map /bin/bash
curl http://localhost/register_service   # from inside the container
```

### Build and test a specific architecture on x86 (using QEMU emulation)

```bash
# Install QEMU binfmt support (one-time)
docker run --privileged --rm tonistiigi/binfmt --install all

# Build for arm64 (Raspberry Pi 4/5) on your x86 machine
docker buildx build --platform linux/arm64/v8 -t custom-map:arm64 --load .

# Build for armv7 (Raspberry Pi 3)
docker buildx build --platform linux/arm/v7 -t custom-map:armv7 --load .
```

---

## Supported Map Types

### XYZ / TMS Tiles
Standard slippy-map tile format. URL must contain `{z}`, `{x}`, `{y}`.
```
https://tile.openstreetmap.org/{z}/{x}/{y}.png
https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}
```

### WMS (Web Map Service)
OGC-standard map service. Provide the base endpoint URL and layer names.
```
https://ows.terrestris.de/osm/service
```

### WMTS (Web Map Tile Service)
OGC tile caching service with a `{z}/{x}/{y}` URL template.
```
https://basemaps.arcgis.com/arcgis/rest/services/.../MapServer/tile/{z}/{y}/{x}
```

### GeoJSON
URL pointing to a `.geojson` file or API. Rendered as a vector overlay.
```
https://my-server.com/api/survey-area.geojson
```

---

## Deployment Guide

### 1. Replace Placeholders
Update `YOUR_NAME`, `YOUR_GITHUB`, `YOUR_ORGANIZATION`, `YOUR_DOCKERHUB_USERNAME` in `Dockerfile` and `metadata.json`.

### 2. Create a Docker Hub Repository
Name it `blueos-custom-map-extension` on Docker Hub.

### 3. Configure GitHub Secrets & Variables

**Secrets** (Settings → Secrets and variables → Actions → Secrets):
| Secret | Value |
|---|---|
| `DOCKER_USERNAME` | Docker Hub username (**not** email) |
| `DOCKER_PASSWORD` | Docker Hub access token (Read & Write) |

**Variables** (Settings → Secrets and variables → Actions → Variables):
| Variable | Example |
|---|---|
| `IMAGE_NAME` | `blueos-custom-map-extension` |
| `MY_NAME` | `Your Name` |
| `MY_EMAIL` | `you@example.com` |
| `ORG_NAME` | `Your Org` |
| `ORG_EMAIL` | `support@yourorg.com` |

### 4. Build & Push
```bash
# Tag a release — triggers the GitHub Actions workflow
git tag v1.0.0
git push origin v1.0.0
```
The workflow builds `arm/v7`, `arm64/v8`, and `amd64` images and pushes them all to Docker Hub under the same tag.

### 5. Manual Install on BlueOS
1. BlueOS → Extensions Manager → Installed tab → **+**
2. Fill in:
   - **Extension Identifier**: `yourusername.custom-map`
   - **Extension Name**: `Custom Map`
   - **Docker image**: `yourusername/blueos-custom-map-extension`
   - **Docker tag**: `v1.0.0`
   - **Custom settings**:
     ```json
     {
       "ExposedPorts": { "80/tcp": {} },
       "HostConfig": {
         "ExtraHosts": ["host.docker.internal:host-gateway"],
         "Binds": ["/usr/blueos/extensions/custom-map:/app/data"],
         "PortBindings": { "80/tcp": [{ "HostPort": "" }] }
       }
     }
     ```

### 6. Verify on BlueOS After Install

```bash
# SSH into BlueOS host, then:
red-pill                                 # drop to base OS
docker ps | grep custom-map              # find the container and its mapped port
curl http://localhost:<PORT>/register_service   # replace <PORT> with actual mapped port
docker logs -f <container-name>          # tail logs to confirm startup message
```

---

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/register_service` | **BlueOS sidebar registration** — must always return 200 |
| `GET` | `/` | Web UI |
| `GET` | `/api/maps` | List all map sources |
| `POST` | `/api/maps` | Add a new map source |
| `PUT` | `/api/maps/{id}` | Update a map source |
| `DELETE` | `/api/maps/{id}` | Delete a map source |
| `PATCH` | `/api/maps/{id}/toggle` | Toggle enabled state |
| `GET` | `/api/maps/export` | Export all as JSON |
| `POST` | `/api/maps/import` | Import map sources from JSON |
| `GET` | `/docs` | Swagger UI (interactive API docs) |

---

## Troubleshooting

### Extension not appearing in BlueOS sidebar
1. Check the container is running: `docker ps | grep custom-map`
2. Find the mapped port: the port listed under `0.0.0.0:XXXXX->80/tcp`
3. Probe the endpoint: `curl http://localhost:<PORT>/register_service`
4. If curl returns JSON → BlueOS should detect it. Restart the Extensions Manager if needed.
5. If curl fails → check logs: `docker logs <container-name>`

### register_service returns nothing / connection refused
- Confirm `uvicorn` started: `docker logs <container> | grep "Application startup"`
- Confirm the container is listening on port 80 internally: `docker exec -it <container> curl localhost/register_service`
- If that works but the host port doesn't → check the `PortBindings` in Custom Settings

### Data not persisting after restart
- Confirm the `Binds` value in Custom Settings matches `/usr/blueos/extensions/custom-map:/app/data`
- Check the directory exists on the host: `ls /usr/blueos/extensions/custom-map/`

---

## License

Apache 2.0
