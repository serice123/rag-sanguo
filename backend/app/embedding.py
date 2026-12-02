"""硅基流动 BAAI/bge-m3，OpenAI 兼容模式，1024 维。"""
import asyncio
import httpx

from .config import get_settings


async def embed_texts(texts: list[str]) -> list[list[float]]:
    s = get_settings()
    url = s.ollama_base_url.rstrip("/") + "/embeddings"
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {s.api_key}"}
    out: list[list[float]] = []
    async with httpx.AsyncClient(timeout=120) as client:
        # 每批 10 条；限制并发，避免同时排队过多请求
        batches = [texts[i:i + 10] for i in range(0, len(texts), 10)]
        sem = asyncio.Semaphore(2)
        async def one(batch):
            async with sem:
                resp = await client.post(url, headers=headers, json={
                    "model": s.embedding_model, "input": batch,
                })
                resp.raise_for_status()
                data = resp.json()
                items = sorted(data["data"], key=lambda x: x.get("index", 0))
                vectors = [item["embedding"] for item in items]
                if any(len(v) != s.embedding_dim for v in vectors):
                    raise RuntimeError(f"{s.embedding_model} 返回向量维度与 EMBEDDING_DIM={s.embedding_dim} 不一致")
                return vectors
        results = await asyncio.gather(*[one(b) for b in batches])
        for group in results:
            out.extend(group)
    return out


async def embed_query(text: str) -> list[float]:
    vecs = await embed_texts([text])
    return vecs[0]
