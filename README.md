# 三国演义 RAG 工作台

一个围绕《三国演义》全文的检索增强问答项目。前端是 Vue 3 单页应用，后端用 FastAPI 提供检索与生成接口，底层用 Milvus 存向量、BM25 做关键词召回、RRF 融合排序，模型侧走硅基流动的 OpenAI 兼容接口（embedding 与 LLM）。

提问后系统会先做多轮指代消解和人物别名扩展，再并行做向量检索和 BM25 检索，融合后取父块上下文交给大模型生成答案，并以 SSE 流式返回。答案会带上原文引用片段，界面里可以展开查看检索轨迹和来源。

## 功能特性

- 全文覆盖：以 120 回《三国演义》原文为语料，切块灌入 Milvus
- 混合检索：向量召回 + BM25 关键词召回，RRF 融合，可选本地 rerank 精排
- 人物别名扩展：孔明、卧龙、诸葛孔明等写法自动归一到人物
- 多轮对话：结合历史消息做指代消解，支持「他」「此人」这类追问
- 流式输出：SSE 先发检索元信息，再逐 token 推送答案
- 原文引用：答案绑定可回溯的原文片段，支持摘录高亮
- 检索试算：/api/retrieve 只看召回结果，不调用大模型，方便调参

## 技术架构

| 层次 | 技术 | 作用 |
| --- | --- | --- |
| 前端 | Vue 3 + TypeScript + Vite | 问答界面、设置面板、来源抽屉、壁纸动效 |
| 检索 Worker | Web Worker | 浏览器端分块与 token 计数 |
| API 服务 | FastAPI | /api/query、/api/query/stream、/api/retrieve、/api/ingest 等接口 |
| 向量库 | Milvus 2.5（Docker） | 存父块 / 子块向量，做近似最近邻检索 |
| 对象存储 | MinIO | 存壁纸资源 |
| 关键词检索 | rank-bm25 + jieba | 中文分词与 BM25 打分 |
| 模型服务 | 硅基流动 OpenAI 兼容接口 | BAAI/bge-m3 embedding + DeepSeek-V3 生成 |

## 技术栈

- 前端：Vue 3、TypeScript、Vite 6、Web Worker
- 后端：Python 3、FastAPI、pydantic-settings、httpx、pymilvus、rank-bm25、jieba
- 基础设施：Docker Compose、Milvus、etcd、MinIO、Attu

## 快速开始

前置条件：本机装好 Docker、Node.js、Python 3。

1. 配置环境变量。复制 backend/.env.example 为 backend/.env，填入硅基流动的 API Key：

   ```bash
   cp backend/.env.example backend/.env
   # 编辑 backend/.env，把 API_KEY 换成自己的
   ```

2. 安装后端依赖：

   ```bash
   cd backend
   python -m venv .venv
   # Windows: .venv\Scripts\activate    macOS/Linux: source .venv/bin/activate
   pip install -r requirements.txt
   ```

3. 启动 Milvus 与 API。在 backend 目录下执行：

   ```bash
   bash start_all.sh
   ```

   脚本会拉起 Docker 里的 Milvus 等服务，等健康检查通过后后台启动 FastAPI（日志写到 backend/uvicorn.log）。

4. 灌入语料。另开一个终端，在 backend 目录下执行：

   ```bash
   python scripts/ingest.py --dry-run   # 先看切块统计
   python scripts/ingest.py             # 正式灌库
   ```

5. 启动前端。回到项目根目录：

   ```bash
   npm install
   npm run dev
   ```

   浏览器打开 http://127.0.0.1:5173。

## 配置说明

配置集中在 backend/.env，主要项如下：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| API_KEY | 空 | 硅基流动 API Key，必填 |
| OLLAMA_BASE_URL | https://api.siliconflow.cn/v1 | OpenAI 兼容接口地址 |
| EMBEDDING_MODEL | BAAI/bge-m3 | embedding 模型 |
| EMBEDDING_DIM | 1024 | 向量维度 |
| LLM_MODEL | deepseek-ai/DeepSeek-V3 | 生成模型 |
| MILVUS_HOST / MILVUS_PORT | 127.0.0.1 / 19530 | 向量库地址 |
| MINIO_ENDPOINT | 127.0.0.1:9000 | 对象存储地址 |
| CORPUS_PATH | ../三国演义.txt | 语料文件路径 |
| CHUNK_SIZE / CHUNK_OVERLAP | 520 / 80 | 切块大小与重叠 |
| VECTOR_TOPK / BM25_TOPK | 30 / 30 | 两路召回数量 |
| RRF_K | 60 | RRF 融合参数 |

切换 embedding 模型后需要重新全量灌库，否则向量维度对不上。

## 主要接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | /api/health | 健康检查，返回模型与连通状态 |
| GET | /api/stats | 向量库统计 |
| POST | /api/ingest | 灌入语料，可带 limit、chunkSize |
| POST | /api/query | 问答，返回答案、引用、检索轨迹 |
| POST | /api/query/stream | 流式问答（SSE） |
| POST | /api/retrieve | 只检索不生成，用于调参 |

## 验证

- `curl http://127.0.0.1:8000/api/health` 应返回 status ok 且 milvusConnected 为 true
- `curl http://127.0.0.1:8000/api/stats` 的 vectorCount 在灌库后应大于 0
- 前端提问「桃园结义立了什么誓？」应返回带原文引用的答案

## 目录结构

```
backend/     FastAPI 服务、检索与生成逻辑、灌库脚本、Docker 编排
src/         Vue 前端源码（组件、状态、mock 数据、类型）
public/      前端静态资源
scripts/     语料构建脚本
三国演义.txt  原始语料
```

## 许可证

MIT License，详见 [LICENSE](LICENSE)。

## 致谢

- 《三国演义》原文来自古典名著公有领域文本
- embedding 与生成能力由硅基流动提供
- 向量检索基于 Milvus，关键词检索基于 rank-bm25 与 jieba
