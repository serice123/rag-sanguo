"""三国演义.txt 切块、向量化、写入 Milvus。"""
import json
from .chunking import iter_corpus_chunks
from .config import get_settings
from .embedding import embed_texts
from .milvus_client import MilvusStore

async def _flush(store, batch):
    vectors = await embed_texts([r["text"] for r in batch])
    for row, vec in zip(batch, vectors):
        row["embedding"] = vec
    store.upsert(batch)

async def run_ingest(limit=None, chunk_size=None, progress=None):
    store = MilvusStore()
    # 全量重建先清库，避免不同 chunkSize / 不同 Embedding 模型下旧向量残留。
    # 这里不吞异常：清库失败必须直接中断，否则会与旧向量混用。
    if limit is None:
        from pymilvus import utility
        store.connect()  # utility 依赖已建立的连接
        # 清掉历史遗留的西游记集合，避免 Attu 里出现无关数据
        for legacy in ("xiyouji_chunks", "xiyouji_parents"):
            if utility.has_collection(legacy):
                utility.drop_collection(legacy)
        if utility.has_collection(store.collection_name):
            utility.drop_collection(store.collection_name)
        if utility.has_collection(store.parent_collection_name):
            utility.drop_collection(store.parent_collection_name)
    store.ensure_collection()
    parents: dict[str, str] = {}
    # 父块先全量写一次，避免子块批次重复 upsert
    for ch in iter_corpus_chunks(chunk_size=chunk_size):
        if limit is not None and ch.id >= f"sg-{limit:05d}":
            break
        if ch.parent_id:
            parents[ch.parent_id] = ch.parent_text
    store.upsert_parents(parents)
    total, batch = 0, []
    for i, chunk in enumerate(iter_corpus_chunks(chunk_size=chunk_size)):
        if limit is not None and i >= limit:
            break
        batch.append({"id": chunk.id, "book": "三国演义", "chapter": chunk.chapter,
                      "chapter_title": chunk.chapter_title, "chunk_id": chunk.id,
                      "text": chunk.text, "source": chunk.source,
                      "parent_id": chunk.parent_id})
        if len(batch) >= 40:
            await _flush(store, batch); total += len(batch)
            if progress: progress(f"已写入 {total} 块")
            batch = []
    if batch:
        await _flush(store, batch); total += len(batch)
    size = chunk_size if chunk_size is not None else get_settings().chunk_size
    try:
        get_settings().index_state_file.write_text(
            json.dumps({"chunkSize": size, "chunks": total}), encoding="utf-8")
    except Exception:
        pass
    return {"written": total, "collection": store.collection_name, "chunkSize": size}
