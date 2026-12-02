#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
echo "[1/3] 启动 Milvus (Docker)..."
docker compose up -d
echo "[2/3] 等待 Milvus 健康..."
until curl -fs http://127.0.0.1:9091/healthz >/dev/null 2>&1; do sleep 2; done
echo "Milvus ready."
echo "[3/3] 启动 FastAPI (后台, 日志 uvicorn.log)..."
nohup uvicorn app.main:app --host 127.0.0.1 --port 8000 > uvicorn.log 2>&1 &
echo "API pid=$!  检查: curl http://127.0.0.1:8000/api/health"
