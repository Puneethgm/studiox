#
# Build context: repo root.
#   docker build -f deploy/ocr-service.Dockerfile -t projectx-ocr-service .
#
# Wraps LiteParse + the local OCRia-nano-1 weights (8.1M params, CPU-only)
# behind a tiny internal HTTP API — same role as apps/wa-web and apps/tg-web:
# a single-purpose bridge the Go API calls over the Docker network, never
# exposed to the internet. See docker-compose.yml's cpuset pin on this
# service — the model needs only one core.
#
FROM python:3.12-slim

WORKDIR /app

COPY apps/ocr-service/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Downloads the model weights into the image at build time (not on first
# request) so a fresh container is immediately ready to serve, and so the
# weights are part of the image layer cache rather than re-fetched on every
# deploy. Agreeing to the model's own license (separate from LiteParse's
# Apache 2.0 — see apps/ocr-service/src/main.py) is required to proceed past
# this step, same as running `lit models pull` interactively would require.
RUN lit models pull ocria-nano

COPY apps/ocr-service/src ./src

EXPOSE 8100
CMD ["uvicorn", "src.main:app", "--host", "0.0.0.0", "--port", "8100", "--workers", "1"]
