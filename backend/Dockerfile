FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    OTD_DATABASE_URL=sqlite:////data/out_the_door.db \
    OTD_LANGGRAPH_CHECKPOINT_PATH=/data/out_the_door_checkpoints.db
WORKDIR /app
COPY backend/pyproject.toml ./
COPY backend/app ./app
COPY demo ./demo
RUN pip install --no-cache-dir . \
    && chmod -R a+rX /app \
    && install -d -o 10001 -g 10001 /data

USER 10001:10001
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
