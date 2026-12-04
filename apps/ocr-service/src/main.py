"""Minimal OCR wrapper around LiteParse + the local OCRia-nano-1 weights.

Internal-only — mirrors apps/wa-web and apps/tg-web's role as a
single-purpose bridge the Go API calls over the Docker network, not
something exposed to the internet. Runs entirely on CPU; the model is
~8.1M parameters, so one core is plenty (see deploy/docker-compose.yml's
cpuset pin on this service).

OCRia-nano-1's weights are licensed separately from LiteParse itself (which
is Apache 2.0) — see the LICENSE file LiteParse downloads alongside the
model under ~/.cache/liteparse/models/ocria-nano. Production use here is
under the license's commercial terms (free under the $2M revenue/funding
thresholds), not the free personal/research tier.
"""

import logging
import os
import tempfile

import liteparse
from fastapi import FastAPI, File, HTTPException, UploadFile

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"))
log = logging.getLogger("ocr-service")

app = FastAPI(title="ocr-service")

# Loaded once at process startup, not per-request — model load (reading the
# ONNX weights off disk) is the expensive part; re-doing it on every call
# would dwarf the ~100ms actual OCR time seen in local testing.
_parser = liteparse.LiteParse()


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/ocr")
async def ocr(file: UploadFile = File(...)):
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="empty file")

    # LiteParse's parse() takes a path (or raw PDF bytes specifically, not
    # arbitrary image bytes) — writing to a real temp file works uniformly
    # for every format it supports (image or PDF) rather than special-casing.
    suffix = os.path.splitext(file.filename or "")[1] or ".png"
    with tempfile.NamedTemporaryFile(suffix=suffix) as tmp:
        tmp.write(data)
        tmp.flush()
        try:
            result = _parser.parse(tmp.name)
        except Exception as err:  # noqa: BLE001 — surfaced as a clean 422 to the caller, not a 500 with a stack trace
            log.warning("ocr parse failed: %s", err)
            raise HTTPException(status_code=422, detail=str(err)) from err

    return {"text": result.text}
