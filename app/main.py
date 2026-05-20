#!/usr/bin/env python3
"""
BlueOS Custom Map Extension
Allows users to integrate and manage custom map sources within BlueOS.
"""

import json
import os
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.requests import Request
from pydantic import BaseModel

# ── Configuration ────────────────────────────────────────────────────────────
DATA_DIR = Path(os.environ.get("DATA_DIR", "/app/data"))
MAPS_FILE = DATA_DIR / "maps.json"
DATA_DIR.mkdir(parents=True, exist_ok=True)

# ── FastAPI App ───────────────────────────────────────────────────────────────
app = FastAPI(
    title="Custom Map Extension",
    description="BlueOS extension for integrating custom map sources",
    version="1.0.0",
)

# CORS — required so BlueOS frontend (served from a different port) can reach
# this backend during development and when proxied through BlueOS core.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/static", StaticFiles(directory="/app/static"), name="static")
templates = Jinja2Templates(directory="/app/templates")


# ── Data Models ───────────────────────────────────────────────────────────────
class MapSource(BaseModel):
    id: Optional[str] = None
    name: str
    type: str                   # "xyz", "wms", "wmts", "geojson", "mbtiles"
    url: str
    attribution: Optional[str] = ""
    min_zoom: Optional[int] = 0
    max_zoom: Optional[int] = 22
    opacity: Optional[float] = 1.0
    enabled: Optional[bool] = True
    # WMS-specific
    wms_layers: Optional[str] = ""
    wms_format: Optional[str] = "image/png"
    # Extra
    description: Optional[str] = ""
    api_key: Optional[str] = ""


# ── Persistence Helpers ───────────────────────────────────────────────────────
def load_maps() -> List[dict]:
    if MAPS_FILE.exists():
        try:
            return json.loads(MAPS_FILE.read_text())
        except Exception:
            return []
    return []


def save_maps(maps: List[dict]) -> None:
    MAPS_FILE.write_text(json.dumps(maps, indent=2))


def generate_id(name: str, existing: List[dict]) -> str:
    base = name.lower().replace(" ", "_").replace("-", "_")
    base = "".join(c for c in base if c.isalnum() or c == "_")
    existing_ids = {m["id"] for m in existing}
    candidate, counter = base, 1
    while candidate in existing_ids:
        candidate = f"{base}_{counter}"
        counter += 1
    return candidate


# ── BlueOS Service Registration ───────────────────────────────────────────────
# BlueOS scans every container running on port 80 for a /register_service
# endpoint.  The response MUST be valid JSON with at minimum: name, description,
# icon, company, version, webpage, and api.  Missing or malformed responses
# cause the extension to silently disappear from the sidebar.
@app.get("/register_service")
async def register_service():
    """
    Required BlueOS endpoint — registers this extension in the sidebar.
    BlueOS probes this path on the dynamically assigned host port.
    Must always return 200 with a complete JSON payload.
    """
    return JSONResponse(
        content={
            # Shown in the BlueOS sidebar
            "name": "Custom Map",
            "description": "Integrate and display custom map sources (XYZ, WMS, WMTS, GeoJSON) for ROV navigation.",
            # Material Design Icon name — see https://pictogrammers.com/library/mdi/
            "icon": "mdi-map",
            "company": "Blue Robotics Community",
            # SemVer version of the HTTP API (not necessarily the image version)
            "version": "1.0.0",
            # Open inside BlueOS frame (not a new browser tab)
            "new_page": False,
            # Required for remote/cloud proxy access — do NOT set False
            "works_in_relative_paths": True,
            # External project page shown in the Extensions Manager
            "webpage": "https://github.com/BlueOS-Community/blueos-custom-map-extension",
            # Swagger UI is served by FastAPI automatically at /docs
            "api": "/docs",
        },
        # Explicit content-type ensures BlueOS parser never rejects the response
        media_type="application/json",
    )


# ── Startup log ───────────────────────────────────────────────────────────────
@app.on_event("startup")
async def on_startup():
    import logging
    logging.basicConfig(level=logging.INFO)
    logger = logging.getLogger("custom-map")
    logger.info("=" * 60)
    logger.info("BlueOS Custom Map Extension started")
    logger.info("  register_service : http://0.0.0.0:80/register_service")
    logger.info("  UI               : http://0.0.0.0:80/")
    logger.info("  API docs         : http://0.0.0.0:80/docs")
    logger.info("  Data directory   : %s", DATA_DIR)
    logger.info("=" * 60)


# ── Frontend ──────────────────────────────────────────────────────────────────
@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})


# ── REST API ──────────────────────────────────────────────────────────────────
@app.get("/api/maps", response_model=List[dict])
async def list_maps():
    """Return all saved map sources."""
    return load_maps()


@app.post("/api/maps", response_model=dict, status_code=201)
async def add_map(map_source: MapSource):
    """Add a new custom map source."""
    maps = load_maps()
    data = map_source.dict()
    data["id"] = generate_id(map_source.name, maps)
    maps.append(data)
    save_maps(maps)
    return data


@app.put("/api/maps/{map_id}", response_model=dict)
async def update_map(map_id: str, map_source: MapSource):
    """Update an existing map source."""
    maps = load_maps()
    for i, m in enumerate(maps):
        if m["id"] == map_id:
            updated = map_source.dict()
            updated["id"] = map_id
            maps[i] = updated
            save_maps(maps)
            return updated
    raise HTTPException(status_code=404, detail=f"Map '{map_id}' not found")


@app.delete("/api/maps/{map_id}")
async def delete_map(map_id: str):
    """Delete a map source."""
    maps = load_maps()
    new_maps = [m for m in maps if m["id"] != map_id]
    if len(new_maps) == len(maps):
        raise HTTPException(status_code=404, detail=f"Map '{map_id}' not found")
    save_maps(new_maps)
    return {"status": "deleted", "id": map_id}


@app.patch("/api/maps/{map_id}/toggle")
async def toggle_map(map_id: str):
    """Enable or disable a map source."""
    maps = load_maps()
    for m in maps:
        if m["id"] == map_id:
            m["enabled"] = not m.get("enabled", True)
            save_maps(maps)
            return {"id": map_id, "enabled": m["enabled"]}
    raise HTTPException(status_code=404, detail=f"Map '{map_id}' not found")


@app.get("/api/maps/export")
async def export_maps():
    """Export all maps as JSON (for backup / sharing)."""
    return JSONResponse(
        content=load_maps(),
        headers={"Content-Disposition": "attachment; filename=custom_maps.json"},
    )


@app.post("/api/maps/import")
async def import_maps(maps: List[MapSource]):
    """Import / merge a list of map sources."""
    existing = load_maps()
    added = []
    for ms in maps:
        data = ms.dict()
        data["id"] = generate_id(ms.name, existing)
        existing.append(data)
        added.append(data)
    save_maps(existing)
    return {"imported": len(added), "maps": added}
