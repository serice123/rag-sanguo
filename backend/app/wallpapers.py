"""壁纸存在本机 MinIO 的独立桶里，接口按需读出，不把桶公开到外网。"""
from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from minio import Minio
from minio.error import S3Error

from .config import get_settings

_client: Minio | None = None


def _client_for() -> Minio:
    global _client
    if _client is None:
        settings = get_settings()
        _client = Minio(
            settings.minio_endpoint,
            access_key=settings.minio_access_key,
            secret_key=settings.minio_secret_key,
            secure=settings.minio_secure,
        )
    return _client


def stream_wallpaper(object_path: str) -> StreamingResponse:
    parts = [part for part in object_path.split("/") if part]
    if not parts or any(part in {".", ".."} for part in parts):
        raise HTTPException(status_code=400, detail="invalid wallpaper path")
    key = "/".join(parts)
    settings = get_settings()
    try:
        obj = _client_for().get_object(settings.minio_wallpaper_bucket, key)
    except S3Error as exc:
        raise HTTPException(status_code=404, detail="wallpaper not found") from exc

    def chunks():
        try:
            yield from obj.stream(64 * 1024)
        finally:
            obj.close()
            obj.release_conn()

    if key.endswith(".webp"):
        media = "image/webp"
    elif key.endswith(".png"):
        media = "image/png"
    elif key.endswith(".atlas"):
        media = "text/plain; charset=utf-8"
    else:
        media = "application/octet-stream"
    return StreamingResponse(
        chunks(),
        media_type=media,
        headers={"Cache-Control": "public, max-age=86400"},
    )
