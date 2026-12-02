"""FastAPI 入口：/api/health /api/stats /api/ingest /api/query /api/query/stream"""
import json
import logging
import re
import time
from typing import Any, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .config import get_settings
from .embedding import embed_query
from .hybrid import (
    ScoredChunk,
    bm25_search,
    expand_query,
    local_rerank,
    pin_event_hits,
    prefer_event_hits,
    rrf_fuse,
    title_match_boost,
)
from .ingest import run_ingest
from .llm import generate_answer, generate_stream, needs_history_rewrite, rewrite_with_history
from .milvus_client import MilvusStore
from .wallpapers import stream_wallpaper

app = FastAPI(title="三国演义 RAG API", version="0.1.0")
logger = logging.getLogger(__name__)
ALLOWED_MODELS = {"deepseek-ai/DeepSeek-V3"}
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
_store = MilvusStore()


class HistoryMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(min_length=1, max_length=4000)


class QueryRequest(BaseModel):
    query: str = Field(min_length=1)
    topK: int = Field(default=6, ge=1, le=50)
    temperature: float = Field(default=0.6, ge=0, le=2)
    threshold: float = Field(default=0.42, ge=0, le=1)
    hybridAlpha: float = Field(default=0.65, ge=0, le=1)
    rerank: bool = False
    model: Optional[str] = None
    chunkSize: int = 520
    chapter: Optional[str] = None
    # 多轮记忆：开启后用 history 做指代消解，并给生成侧带短上文
    multiTurn: bool = True
    history: list[HistoryMessage] = Field(default_factory=list)


class IngestRequest(BaseModel):
    limit: Optional[int] = None
    chunkSize: Optional[int] = Field(default=None, ge=64, le=4096)


def _snippet(query: str, text: str, limit: int = 48) -> str:
    """从原文里截一段能对上问句的原句，保证是 text 的子串，供摘录高亮。"""
    raw = text or ""
    origins: list[int] = []
    compact_chars: list[str] = []
    for index, char in enumerate(raw):
        if char.isspace():
            continue
        compact_chars.append(char)
        origins.append(index)
    compact = "".join(compact_chars)
    if not compact:
        return ""
    best_at = -1
    best_len = 0
    for piece in re.findall(r"[\u4e00-\u9fff]{2,8}", query):
        needles = [piece]
        if len(piece) > 2:
            needles.extend(piece[i:i + 2] for i in range(len(piece) - 1))
        for needle in needles:
            if len(needle) < 2:
                continue
            at = compact.find(needle)
            if at >= 0 and len(needle) > best_len:
                best_at = at
                best_len = len(needle)
    if best_at < 0:
        end = min(len(origins), limit)
        return raw[origins[0]:origins[end - 1] + 1] if end else ""
    start = max(0, best_at - 10)
    end = min(len(origins), start + limit)
    start = max(0, end - limit)
    return raw[origins[start]:origins[end - 1] + 1]


def as_front_chunk(
    sc: ScoredChunk,
    docs: dict[str, dict[str, Any]],
    rank: int,
    *,
    parent_text: str = "",
    keyword_score: float = 0.0,
    display_score: float = 0.0,
    passed: bool = False,
    highlight: str = "",
) -> dict[str, Any]:
    d = docs.get(sc.id, {})
    vector = max(0.0, min(1.0, float(d.get("vector_score") or 0)))
    shown = max(0.0, min(1.0, display_score))
    keyword = max(0.0, min(1.0, keyword_score))
    return {
        "id": sc.id,
        "chapter": d.get("chapter", ""),
        "chapterTitle": d.get("chapter_title", ""),
        "text": d.get("text", ""),
        "highlight": highlight,
        "score": round(shown, 6),
        "vectorScore": round(vector, 6),
        "keywordScore": round(keyword, 6),
        "rerankScore": round(shown, 6),
        "rank": rank,
        "passed": passed,
        "cited": False,
        "volume": "", "tags": [], "keywords": [], "concepts": [],
        "offset": 0, "tokens": len(d.get("text", "")),
        "parentText": parent_text,
    }


def bind_citations(answer: str, chunks: list[dict[str, Any]]) -> tuple[str, list[str]]:
    """[n] 对应第 n 条已注入片段。返回的 id 列表按下标对齐，方便前端 citations[n-1]。"""
    injected = [c for c in chunks if c.get("passed")]
    found: list[int] = []
    for raw in re.findall(r"\[(\d+)\]", answer):
        number = int(raw)
        if 1 <= number <= len(injected) and number not in found:
            found.append(number)
    if not found and injected:
        answer = answer.rstrip() + "\n\n[1]"
        found = [1]
    found_set = set(found)
    for chunk in chunks:
        chunk["cited"] = bool(chunk.get("passed") and chunk["rank"] in found_set)
    return answer, [chunk["id"] for chunk in injected]


def make_followups(chunks: list[dict[str, Any]]) -> list[str]:
    top = next((c for c in chunks if c.get("cited")), None) or next((c for c in chunks if c.get("passed")), None)
    if not top:
        return ["桃园结义立了什么誓？", "三顾茅庐时诸葛亮说了什么？"]
    chapter = top.get("chapter") or "这一回"
    title = top.get("chapterTitle") or ""
    label = f"{chapter}《{title}》" if title else chapter
    return [f"展开讲讲{label}", f"{chapter}里还有哪些相关情节？"]


def trace(step, label, detail, ms):
    return {"key": step, "label": label, "detail": detail, "ms": ms}


def _current_chunk_size(s) -> int:
    try:
        return int(json.loads(s.index_state_file.read_text("utf-8")).get("chunkSize", s.chunk_size))
    except Exception:
        return s.chunk_size


@app.get("/wallpapers/{object_path:path}")
def get_wallpaper(object_path: str):
    return stream_wallpaper(object_path)


@app.get("/api/health")
async def health():
    s = get_settings()
    milvus_ok = False
    try:
        from pymilvus import connections
        connections.connect(host=s.milvus_host, port=s.milvus_port)
        milvus_ok = True
    except Exception:
        pass
    return {
        "status": "ok", "milvusConnected": milvus_ok,
        "ollamaConfigured": bool(s.api_key),
        "provider": "siliconflow",
        "version": "0.1.0", "model": s.llm_model,
        "embeddingModel": s.embedding_model, "dim": s.embedding_dim,
    }


@app.get("/api/stats")
async def stats():
    try:
        st = _store.stats()
    except Exception as exc:
        raise HTTPException(503, f"Milvus 不可用: {exc}")
    s = get_settings()
    return {
        "collection": s.milvus_collection, "vectorCount": st.get("entities", 0),
        "dim": s.embedding_dim, "embeddingModel": s.embedding_model,
        "llmModel": s.llm_model, "chapters": 120,
        "chunkSize": _current_chunk_size(s),
    }


@app.post("/api/ingest")
async def ingest(req: IngestRequest):
    try:
        result = await run_ingest(req.limit, req.chunkSize)
    except Exception as exc:
        raise HTTPException(500, f"灌库失败: {exc}")
    return {"status": "ok", **result}


async def prepare_retrieval(req: QueryRequest) -> dict[str, Any]:
    """多轮消解→别名扩展→向量→混合检索→RRF→阈值→父块上下文，/api/query 与流式端点共用。"""
    s = get_settings()
    index_stats = _store.stats()
    if not index_stats.get("entities", 0):
        raise HTTPException(
            status_code=503,
            detail="Milvus 向量库为空，请先在设置中重建索引（灌入《三国演义》语料）后再提问。",
        )
    t0 = time.perf_counter()
    model = req.model if req.model in ALLOWED_MODELS else None
    history = (
        [{"role": m.role, "content": m.content} for m in req.history[-6:]]
        if req.multiTurn and req.history
        else []
    )

    resolved = req.query.strip()
    rewrite_ms = 0
    skipped_coref = False
    if history:
        if needs_history_rewrite(req.query):
            t = time.perf_counter()
            resolved = await rewrite_with_history(req.query, history, model)
            rewrite_ms = int((time.perf_counter() - t) * 1000)
        else:
            skipped_coref = True

    expanded = expand_query(resolved)
    rewrite_detail = f"原句：{req.query}"
    if resolved != req.query:
        rewrite_detail += f" → 多轮消解：{resolved}"
    elif skipped_coref:
        rewrite_detail += " → 问句已完整，跳过指代消解"
    if expanded != resolved:
        rewrite_detail += f" → 别名扩展：{expanded}"
    if history:
        rewrite_detail += f" · 上文 {len(history)} 条"
    elif req.multiTurn:
        rewrite_detail += " · 多轮开但无上文"
    else:
        rewrite_detail += " · 多轮关"
    traces = [trace("rewrite", "Query 改写", rewrite_detail, max(rewrite_ms, 1))]

    t = time.perf_counter()
    qv = await embed_query(expanded)
    traces.append(trace("embed", "向量化", f"{s.embedding_model} → {s.embedding_dim} 维", int((time.perf_counter() - t) * 1000)))

    t = time.perf_counter()
    try:
        hits = _store.search(qv, s.vector_topk, req.chapter)
    except Exception:
        hits = []
    docs = {h["id"]: h for h in hits}
    dense = [ScoredChunk(h["id"], float(h.get("vector_score", 0))) for h in hits]
    all_docs = _store.all_chunks()
    # 标量过滤：按回目过滤同时作用于向量与 BM25 两路，保证候选集合口径一致
    if req.chapter:
        all_docs = [d for d in all_docs if d.get("chapter") == req.chapter]
    sparse = bm25_search(resolved, all_docs, s.bm25_topk)
    sparse_ids = {c.id for c in sparse}
    for h in all_docs:
        if h["id"] in sparse_ids and h["id"] not in docs:
            docs[h["id"]] = h
    scope = f"标量过滤：{req.chapter}；" if req.chapter else "标量过滤：未限定回目；"
    traces.append(trace("retrieve", "混合检索", f"{scope}Milvus 向量 {len(dense)} + BM25 {len(sparse)}，RRF k={s.rrf_k}", int((time.perf_counter() - t) * 1000)))

    fused_all = rrf_fuse(
        [dense, sparse], k=s.rrf_k, weights=[req.hybridAlpha, 1.0 - req.hybridAlpha],
    )
    fused = pin_event_hits(resolved, fused_all, sparse, docs, max(req.topK * 4, 20))
    rr_scores: dict[str, float] = {}
    if req.rerank:
        t = time.perf_counter()
        ranked = local_rerank(resolved, fused, docs, len(fused))
        rr_scores = {c.id: c.score for c in ranked}
        traces.append(trace("rerank", "Rerank 精排",
                            f"本地词面重排 {len(ranked)} 条候选（无 Cross-Encoder，不联网）",
                            int((time.perf_counter() - t) * 1000)))
    else:
        ranked = fused
        traces.append(trace("rerank", "Rerank 精排", "已停用，使用 RRF 排序", 0))

    ranked = sorted(
        (ScoredChunk(item.id, item.score * title_match_boost(resolved, docs.get(item.id, {}))) for item in ranked),
        key=lambda item: item.score,
        reverse=True,
    )
    ranked = prefer_event_hits(resolved, ranked, docs)
    max_f = ranked[0].score if ranked else 1.0

    def relative(item: ScoredChunk) -> float:
        return item.score / (max_f or 1.0)

    injected = [c for c in ranked if c.id in docs and relative(c) >= req.threshold][:req.topK]
    failed = [c for c in ranked if c.id in docs and relative(c) < req.threshold][:req.topK]
    shown = injected + failed
    injected_ids = {c.id for c in injected}
    parent_ids = list(dict.fromkeys(
        docs[c.id].get("parent_id", "") for c in injected if docs[c.id].get("parent_id")
    ))
    parents = _store.get_parents(parent_ids)
    sparse_scores = {c.id: max(0.0, c.score) for c in sparse}
    kw_max = max((sparse_scores.get(c.id, 0.0) for c in shown), default=0.0) or 1.0
    chunks = []
    for index, item in enumerate(shown):
        parent_id = docs[item.id].get("parent_id", "")
        chunks.append(as_front_chunk(
            item, docs, index + 1,
            parent_text=parents.get(parent_id, ""),
            keyword_score=sparse_scores.get(item.id, 0.0) / kw_max,
            display_score=relative(item),
            passed=item.id in injected_ids,
            highlight=_snippet(resolved, docs[item.id].get("text", "")),
        ))
    held = sum(1 for c in chunks if not c["passed"])
    traces.append(trace(
        "context", "上下文组装",
        f"注入 {len(injected)} 条，未达标 {held} 条仅供对照 · 父块 {len(parents)} 个",
        1,
    ))

    ctx = []
    for item in injected:
        row = dict(docs[item.id])
        row["text"] = parents.get(row.get("parent_id", ""), row["text"])
        ctx.append(row)

    def metrics(answer_len: int) -> dict[str, Any]:
        rels = [relative(item) for item in injected]
        return {
            "latency": int((time.perf_counter() - t0) * 1000),
            "topK": req.topK, "rerank": bool(req.rerank),
            "tokens": answer_len, "contextTokens": sum(len(c["text"]) for c in ctx),
            "confidence": round(sum(rels) / len(rels), 4) if rels else 0,
        }

    return {
        "s": s, "resolved": resolved, "expanded": expanded, "history": history,
        "traces": traces, "chunks": chunks, "ctx": ctx, "rr_scores": rr_scores,
        "top": injected, "metrics": metrics,
        "keywords": [t for t in expand_query(resolved).split() if t != resolved][:8],
        "model": model,
    }


@app.post("/api/query")
async def query(req: QueryRequest):
    try:
        p = await prepare_retrieval(req)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("查询准备失败")
        raise HTTPException(500, f"查询准备失败（{type(exc).__name__}）: {exc}") from exc

    t = time.perf_counter()
    answer = await generate_answer(
        p["resolved"], p["ctx"], req.temperature, p["model"], p["history"],
    )
    generate_ms = int((time.perf_counter() - t) * 1000)
    hist_note = f" · 带上文 {len(p['history'])} 条" if p["history"] else ""
    p["traces"].append(trace(
        "generate", "答案生成",
        f"{p['model'] or p['s'].llm_model} · {len(p['top'])} 条父块上下文{hist_note}",
        generate_ms,
    ))

    answer, citations = bind_citations(answer, p["chunks"])
    payload = p["metrics"](len(answer))
    payload["generateMs"] = generate_ms
    return {
        "rewrittenQuery": p["expanded"], "keywords": p["keywords"], "chunks": p["chunks"],
        "trace": p["traces"], "answer": answer, "citations": citations,
        "followups": make_followups(p["chunks"]), "metrics": payload,
    }


@app.post("/api/retrieve")
async def retrieve(req: QueryRequest):
    """参数试算：只做检索，不调用大模型。"""
    try:
        p = await prepare_retrieval(req)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("检索准备失败")
        raise HTTPException(500, f"检索准备失败（{type(exc).__name__}）: {exc}") from exc
    return {
        "rewrittenQuery": p["expanded"], "keywords": p["keywords"],
        "chunks": p["chunks"], "trace": p["traces"],
    }


def _sse(payload: dict[str, Any]) -> str:
    return "data: " + json.dumps(payload, ensure_ascii=False) + "\n\n"


@app.post("/api/query/stream")
async def query_stream(req: QueryRequest):
    """真流式：SSE 先发 meta（改写/检索/重排/chunks），再逐 token 发 delta，最后 done。"""
    try:
        p = await prepare_retrieval(req)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(500, f"查询失败: {exc}")

    chunks = p["chunks"]
    hist_note = f" · 带上文 {len(p['history'])} 条" if p["history"] else ""
    meta_trace = list(p["traces"]) + [
        trace("generate", "答案生成", f"{p['model'] or p['s'].llm_model} · 流式输出{hist_note}", 0),
    ]
    meta = {
        "type": "meta",
        "rewrittenQuery": p["expanded"], "keywords": p["keywords"],
        "chunks": chunks, "trace": meta_trace,
        "citations": [c["id"] for c in chunks if c.get("passed")],
    }

    async def event_gen():
        yield _sse(meta)
        parts: list[str] = []
        try:
            started = time.perf_counter()
            async for delta in generate_stream(
                p["resolved"], p["ctx"], req.temperature, p["model"], p["history"],
            ):
                parts.append(delta)
                yield _sse({"type": "delta", "text": delta})
            full = "".join(parts)
            if "[" not in full and any(c.get("passed") for c in chunks):
                yield _sse({"type": "delta", "text": "\n\n[1]"})
                full += "\n\n[1]"
            bind_citations(full, chunks)
            generate_ms = int((time.perf_counter() - started) * 1000)
            payload = p["metrics"](len(full))
            payload["generateMs"] = generate_ms
            yield _sse({
                "type": "done",
                "metrics": payload,
                "followups": make_followups(chunks),
                "citations": [c["id"] for c in chunks if c.get("passed")],
            })
        except Exception as exc:
            logger.exception("流式答案生成失败")
            yield _sse({"type": "error", "message": str(exc)})

    return StreamingResponse(
        event_gen(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
