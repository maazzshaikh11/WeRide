# ETA sidecar (LightGBM inference) — Cloud Run image.
# Build:  gcloud run deploy weride-eta-sidecar --source . --region asia-south1
FROM python:3.11-slim

WORKDIR /app

# LightGBM's native library links against libgomp (absent from slim images).
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 \
 && rm -rf /var/lib/apt/lists/*

# Inference only: the training scripts' pandas/scikit-learn are not needed
# (they add ~300 MB and slow the cold start).
RUN pip install --no-cache-dir flask lightgbm

COPY sidecar.py .
COPY eta_model.txt .

ENV MODEL_PATH=/app/eta_model.txt
ENV PORT=8080

EXPOSE 8080

CMD ["python", "sidecar.py"]
