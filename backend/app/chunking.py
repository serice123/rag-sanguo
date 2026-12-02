"""按章结构切块 + 递归字符切分，处理《三国演义》120 回。

父子切块：parent 为大块（默认 2×chunk_size），child 为小块（默认 chunk_size）。
向量库只存 child；命中后可按 parent_id 回查父块补充上下文。
"""
import re
from pathlib import Path
from dataclasses import dataclass, field
from typing import Iterator

from .config import get_settings

CHAPTER_RE = re.compile(r"^第([0-9一二三四五六七八九十百零〇]+)回\s*(.*)$")
SEPARATORS = ["\n\n", "\n", "。", "！", "？", "；", "，", " ", ""]


@dataclass
class Chunk:
    id: str
    chapter: str
    chapter_title: str
    text: str
    source: str
    characters: list[str] = field(default_factory=list)
    parent_id: str = ""
    parent_text: str = ""
    level: str = "child"


def normalize_chapter(raw: str) -> str:
    m = CHAPTER_RE.match(raw.strip())
    if not m:
        return raw.strip()
    return f"第{m.group(1)}回"


def split_recursive(text: str, size: int, overlap: int) -> list[str]:
    text = text.strip()
    if len(text) <= size:
        return [text] if text else []
    for sep in SEPARATORS:
        if not sep:
            break
        parts = [p.strip() for p in text.split(sep) if p.strip()]
        if len(parts) <= 1:
            continue
        out: list[str] = []
        buf = ""
        for part in parts:
            piece = part if not sep else part + sep
            if len(buf) + len(piece) <= size:
                buf += piece
            else:
                if buf:
                    out.append(buf.strip())
                    tail = buf[-overlap:] if overlap > 0 else ""
                    buf = tail + piece
                else:
                    out.append(piece.strip())
                    buf = ""
        if buf.strip():
            out.append(buf.strip())
        if all(len(x) <= size for x in out):
            return out
    return [text[i:i + size] for i in range(0, len(text), size)]


def _source_of(raw: str) -> str:
    """取前 24 个非空白字符当来源定位。"""
    return re.sub(r"\s+", "", raw)[:24]


def iter_corpus_chunks(path=None, chunk_size=None, chunk_overlap=None) -> Iterator[Chunk]:
    s = get_settings()
    size = chunk_size if chunk_size is not None else s.chunk_size
    overlap = chunk_overlap if chunk_overlap is not None else s.chunk_overlap
    corpus = Path(path) if path else s.corpus_file
    corpus = corpus if corpus.is_absolute() else (s.corpus_file.parent / corpus)
    chapter, title, buf = "", "", []
    counter = 0
    with corpus.open("r", encoding="utf-8") as f:
        for raw in f:
            raw = raw.rstrip("\n")
            m = CHAPTER_RE.match(raw.strip())
            if m:
                if buf:
                    counter += _child_count("\n".join(buf), size, overlap)
                    yield from _emit_chapter(chapter, title, "\n".join(buf), size, overlap, counter - _child_count("\n".join(buf), size, overlap))
                    buf = []
                chapter = f"第{m.group(1)}回"
                title = m.group(2).strip()
                continue
            if not chapter:
                continue
            buf.append(raw.strip())
    if buf:
        yield from _emit_chapter(chapter, title, "\n".join(buf), size, overlap, counter)


def _child_count(text: str, size: int, overlap: int) -> int:
    parent_size = max(size * 2, size + 1)
    return sum(len(split_recursive(p, size, overlap)) for p in split_recursive(text, parent_size, overlap))


def _emit_chapter(chapter: str, title: str, body: str, size: int, overlap: int, start: int) -> Iterator[Chunk]:
    body = body.strip()
    if not body:
        return
    parent_size = max(size * 2, size + 1)
    parents = split_recursive(body, parent_size, overlap)
    counter = start
    for p_idx, parent_text in enumerate(parents):
        parent_id = f"sg-p{counter:05d}"
        children = split_recursive(parent_text, size, overlap)
        for child_text in children:
            yield Chunk(
                id=f"sg-{counter:05d}",
                chapter=chapter, chapter_title=title,
                text=child_text, source=_source_of(parent_text),
                characters=[], parent_id=parent_id,
                parent_text=parent_text, level="child",
            )
            counter += 1
