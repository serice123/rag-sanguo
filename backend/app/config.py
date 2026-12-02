from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ollama_base_url: str = "https://api.siliconflow.cn/v1"
    api_key: str = ""
    embedding_model: str = "BAAI/bge-m3"
    embedding_dim: int = 1024
    llm_model: str = "deepseek-ai/DeepSeek-V3"

    milvus_host: str = "127.0.0.1"
    milvus_port: int = 19530
    minio_endpoint: str = "127.0.0.1:9000"
    minio_access_key: str = "minioadmin"
    minio_secret_key: str = "minioadmin"
    minio_secure: bool = False
    minio_wallpaper_bucket: str = "sanguo-wallpapers"
    milvus_collection: str = "sanguo_chunks"
    milvus_parent_collection: str = "sanguo_parents"

    corpus_path: str = "../三国演义.txt"
    chunk_size: int = 520
    chunk_overlap: int = 80

    vector_topk: int = 50
    bm25_topk: int = 50
    rrf_k: int = 60

    @property
    def corpus_file(self) -> Path:
        p = Path(self.corpus_path)
        return p if p.is_absolute() else (BACKEND_DIR / p).resolve()

    @property
    def index_state_file(self) -> Path:
        return BACKEND_DIR / ".index_state.json"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
