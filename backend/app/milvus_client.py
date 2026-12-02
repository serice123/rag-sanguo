"""Milvus 集合管理与向量检索。"""
from typing import Any

from pymilvus import Collection, CollectionSchema, DataType, FieldSchema, connections, utility

from .config import get_settings


class MilvusStore:
    def __init__(self):
        s = get_settings()
        self.collection_name = s.milvus_collection
        self.parent_collection_name = s.milvus_parent_collection
        self.dim = s.embedding_dim
        self._connected = False

    def connect(self):
        if self._connected:
            return
        s = get_settings()
        connections.connect(alias="default", host=s.milvus_host, port=s.milvus_port)
        self._connected = True

    def ensure_parent_collection(self) -> Collection:
        """父块集合：只存 id -> 完整父文本，不向量化。"""
        self.connect()
        if utility.has_collection(self.parent_collection_name):
            col = Collection(self.parent_collection_name)
            col.load()
            return col
        fields = [
            FieldSchema(name="id", dtype=DataType.VARCHAR, max_length=128, is_primary=True, auto_id=False),
            FieldSchema(name="text", dtype=DataType.VARCHAR, max_length=8192),
            FieldSchema(name="placeholder", dtype=DataType.FLOAT_VECTOR, dim=2),
        ]
        col = Collection(name=self.parent_collection_name, schema=CollectionSchema(fields, description="三国演义 RAG parent chunks, 2-d placeholder for Milvus schema"))
        col.create_index(field_name="placeholder", index_params={"index_type":"FLAT","metric_type":"L2","params":{}})
        col.load()
        return col

    def upsert_parents(self, parents: dict[str, str]) -> int:
        if not parents:
            return 0
        col = self.ensure_parent_collection()
        ids, texts = list(parents.keys()), list(parents.values())
        # Milvus VARCHAR 上限 8192，超长父块截断
        texts = [t[:8192] for t in texts]
        col.upsert([ids, texts, [[0.0, 0.0] for _ in ids]])
        col.flush()
        return len(ids)

    def get_parents(self, ids: list[str]) -> dict[str, str]:
        if not ids:
            return {}
        col = self.ensure_parent_collection()
        expr = "id in [" + ",".join(chr(34) + i.replace(chr(92), chr(92)*2).replace(chr(34), chr(92)+chr(34)) + chr(34) for i in ids) + "]"
        rows = col.query(expr=expr, output_fields=["id", "text"], limit=len(ids))
        return {r["id"]: r.get("text", "") for r in rows}

    def ensure_collection(self) -> Collection:
        self.connect()
        if utility.has_collection(self.collection_name):
            col = Collection(self.collection_name)
            col.load()
            return col
        fields = [
            FieldSchema(name="id", dtype=DataType.VARCHAR, max_length=128, is_primary=True, auto_id=False),
            FieldSchema(name="book", dtype=DataType.VARCHAR, max_length=64),
            FieldSchema(name="chapter", dtype=DataType.VARCHAR, max_length=64),
            FieldSchema(name="chapter_title", dtype=DataType.VARCHAR, max_length=128),
            FieldSchema(name="chunk_id", dtype=DataType.VARCHAR, max_length=64),
            FieldSchema(name="text", dtype=DataType.VARCHAR, max_length=8192),
            FieldSchema(name="source", dtype=DataType.VARCHAR, max_length=512),
            FieldSchema(name="parent_id", dtype=DataType.VARCHAR, max_length=128),
            FieldSchema(name="embedding", dtype=DataType.FLOAT_VECTOR, dim=self.dim),
        ]
        schema = CollectionSchema(fields, description="三国演义 RAG chunks, 1024-d")
        col = Collection(name=self.collection_name, schema=schema)
        col.create_index(
            field_name="embedding",
            index_params={"index_type": "HNSW", "metric_type": "COSINE", "params": {"M": 16, "efConstruction": 200}},
        )
        col.load()
        return col

    def upsert(self, rows: list[dict[str, Any]]) -> int:
        col = self.ensure_collection()
        ids, books, chapters, titles, chunk_ids, texts, sources, parent_ids, vectors = [], [], [], [], [], [], [], [], []
        for r in rows:
            vec = [float(x) for x in r["embedding"]]
            if len(vec) != self.dim:
                raise ValueError(f"embedding dim={len(vec)} expected {self.dim}")
            ids.append(r["id"])
            books.append(r.get("book", "三国演义"))
            chapters.append(r["chapter"])
            titles.append(r.get("chapter_title", ""))
            chunk_ids.append(r["chunk_id"])
            texts.append(r["text"][:8192])
            sources.append(r.get("source", ""))
            parent_ids.append(r.get("parent_id", ""))
            vectors.append(vec)
        col.upsert([ids, books, chapters, titles, chunk_ids, texts, sources, parent_ids, vectors])
        col.flush()
        return len(rows)

    def search(self, query_vec: list[float], top_k: int, chapter: str | None = None) -> list[dict[str, Any]]:
        col = self.ensure_collection()
        expr = None
        if chapter:
            bs, dq = chr(92), chr(34)
            esc = chapter.replace(bs, bs + bs).replace(dq, bs + dq)
            expr = "chapter == " + dq + esc + dq
        res = col.search(
            data=[[float(x) for x in query_vec]],
            anns_field="embedding",
            param={"metric_type": "COSINE", "params": {"ef": 64}},
            limit=top_k,
            expr=expr,
            output_fields=["id", "book", "chapter", "chapter_title", "chunk_id", "text", "source", "parent_id"],
        )
        out = []
        for hit in res[0]:
            e = hit.entity
            out.append({
                "id": e.get("id"), "book": e.get("book"), "chapter": e.get("chapter"),
                "chapter_title": e.get("chapter_title"), "chunk_id": e.get("chunk_id"),
                "text": e.get("text"), "source": e.get("source"), "parent_id": e.get("parent_id") or "",
                "vector_score": float(hit.distance),
            })
        return out

    def all_chunks(self) -> list[dict[str, Any]]:
        col = self.ensure_collection()
        rows = col.query(expr="id != ''", output_fields=[
            "id", "book", "chapter", "chapter_title", "chunk_id", "text", "source", "parent_id"
        ], limit=16384)
        return rows

    def stats(self) -> dict[str, Any]:
        self.connect()
        exists = utility.has_collection(self.collection_name)
        if not exists:
            return {"exists": False, "entities": 0}
        col = Collection(self.collection_name)
        return {"exists": True, "entities": col.num_entities}
