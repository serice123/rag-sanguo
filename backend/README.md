# 三国演义 RAG 真实后端

FastAPI + 硅基流动 API（embedding 与 LLM）+ Docker Milvus + BM25 + RRF（不使用云端 Rerank）。

## 一键启动（推荐）

```bash
cd D:/rag-sanguo/backend
bash start_all.sh   # 启动 Milvus + FastAPI
```

前端另开一个终端：

```bash
cd D:/rag-sanguo
npm run dev   # 前端固定使用 http://127.0.0.1:5173
```

## 配置硅基流动

复制 .env.example 为 .env，填入：

```bash
OLLAMA_BASE_URL=https://api.siliconflow.cn/v1
API_KEY=你的硅基流动APIKey
EMBEDDING_MODEL=BAAI/bge-m3
EMBEDDING_DIM=1024
LLM_MODEL=deepseek-ai/DeepSeek-V3
```

embedding 与聊天都走硅基流动的 OpenAI 兼容接口，不再需要本地 Ollama。
切换过 embedding 模型后需重新全量灌库。

## 安装依赖

```bash
python -m venv .venv
.venv/Scripts/activate
pip install -r requirements.txt
```

## 灌数据

```bash
python scripts/ingest.py --dry-run
python scripts/ingest.py
```

## 启动 API（不用 start_all 时可手动）

```bash
uvicorn app.main:app --reload --port 8000
```

## 接口

- GET /api/health（返回 provider=siliconflow 与模型信息）
- GET /api/stats
- POST /api/ingest body: {"limit": null, "chunkSize": 520}
- POST /api/query body: {"query": "桃园结义立了什么誓？", "topK": 6, "hybridAlpha": 0.65, "rerank": false, "threshold": 0.42, "temperature": 0.6}

## 切块与索引状态

CHUNK_SIZE / CHUNK_OVERLAP 默认 520 / 80。全量 ingest 记 .index_state.json。
Milvus 用本地已有 v2.5.0 与 minio:latest 镜像。

## 评估

```bash
# 采集真实数据到 scratch/eval/_eval_raw.json 后：
SILICONFLOW_API_KEY=你的key python -X utf8 scripts/eval_rag_real.py
```

报告生成到 scratch/eval/RAG评估报告.md，四指标由 DeepSeek-V3 做 LLM-as-judge。

