"""BM25 关键词检索 + RRF 倒数排名融合（含三国事件/人物别名扩展）。"""
import re
from dataclasses import dataclass
from typing import Iterable

import jieba
from rank_bm25 import BM25Okapi


@dataclass
class ScoredChunk:
    id: str
    score: float


# 人物别名：口语称谓 → 原文常用名
NAME_ALIASES: dict[str, list[str]] = {
    "诸葛亮": ["孔明", "卧龙", "武侯"],
    "刘备": ["玄德", "刘玄德", "先主"],
    "曹操": ["孟德", "曹孟德", "魏王"],
    "关羽": ["云长", "关云长"],
    "张飞": ["翼德", "张翼德"],
    "赵云": ["子龙", "赵子龙"],
    "周瑜": ["公瑾", "周公瑾"],
    "司马懿": ["仲达"],
    "吕布": ["奉先"],
}

# 事件别名：口语/后世概括 → 原文用语（不用「茅庐/三顾」这类会把向量带偏的拜访场景词）
EVENT_ALIASES: dict[str, list[str]] = {
    "隆中对": ["隆中对策", "隆中决策", "定三分", "三分天下", "鼎足之势", "荆州", "益州", "汉室可兴"],
    "三顾茅庐": ["三顾", "草庐"],
    "桃园结义": ["桃园", "结义"],
    "挟天子以令诸侯": ["挟天子", "令诸侯", "奉天子"],
    "赤壁之战": ["赤壁", "火攻", "连环计"],
    "空城计": ["弹琴", "操琴"],
    "华容道": ["华容", "义释曹操"],
    "七擒孟获": ["七擒", "孟获"],
    "六出祁山": ["祁山", "北伐"],
    "过五关斩六将": ["五关", "斩将"],
    "败走麦城": ["麦城", "临沮", "走麦城"],
    "白帝城": ["永安", "托孤"],
    "托孤": ["白帝城", "永安", "遗诏"],
    "装病": ["诈病", "称病"],
    "诈病": ["装病"],
}

# 问「怎么死的」时补该人物的结局场景，避免人名把华容道、三顾茅庐顶到前面
_DEATH_CUES = ("怎么死", "之死", "死去", "去世", "遇害", "病逝", "归天", "被气死", "气死", "死了", "身亡", "丧命")
_DEATH_TERMS: dict[str, list[str]] = {
    "关羽": ["麦城", "败走麦城", "临沮"],
    "周瑜": ["柴桑", "巴丘"],
    "刘备": ["白帝城", "永安", "托孤"],
    "诸葛亮": ["五丈原"],
}

# 这些词在很多回的标题里都会出现，可以参与 BM25，但不参与标题加权
_BROAD_TERMS = {"荆州", "益州", "北伐", "火攻", "连环计", "汉室可兴", "空城"}

_exact_words: set[str] = set()
for _k in list(NAME_ALIASES) + list(EVENT_ALIASES):
    for _w in [_k] + list(NAME_ALIASES.get(_k, [])) + list(EVENT_ALIASES.get(_k, [])):
        if _w and _w not in _exact_words:
            jieba.add_word(_w, freq=10000)
            _exact_words.add(_w)
for _terms in _DEATH_TERMS.values():
    for _w in _terms:
        if _w and _w not in _exact_words:
            jieba.add_word(_w, freq=10000)
            _exact_words.add(_w)

_HAN = re.compile(r"[\u4e00-\u9fff]")


def tokenize(text: str) -> list[str]:
    """分词 + 中文二元组，便于匹配「隆中决策」等标题/原文词。"""
    out: list[str] = []
    for t in jieba.lcut(text):
        t = t.strip()
        if not t:
            continue
        out.append(t)
        if len(t) > 2 and _HAN.search(t):
            out.extend(t[i:i + 2] for i in range(len(t) - 1))
    return out


def expand_query(query: str) -> str:
    """补齐原文用语，只用于检索，不改展示给用户的原句。

    人名只在用户用了字、号时补回本名，不再把「云长 / 玄德」整组塞进问句。
    事件别名照常扩展。问到死讯时再补该人物的结局场景。
    """
    extra: list[str] = []
    for key, aliases in EVENT_ALIASES.items():
        if key in query:
            extra.extend(aliases)
        elif any(alias in query for alias in aliases):
            extra.append(key)
    for key, aliases in NAME_ALIASES.items():
        if key not in query and any(alias in query for alias in aliases):
            extra.append(key)
    if any(cue in query for cue in _DEATH_CUES):
        for key, terms in _DEATH_TERMS.items():
            names = [key, *NAME_ALIASES.get(key, [])]
            if any(name in query for name in names):
                extra.extend(terms)
    seen: list[str] = []
    for word in extra:
        if word and word not in seen and word not in query:
            seen.append(word)
    if not seen:
        return query
    return (query + " " + " ".join(seen[:16])).strip()


def _field_text(d: dict) -> str:
    """字段增强：回目与标题各重复一次，让标题词进入 BM25 词表。"""
    ch = d.get("chapter", "")
    title = d.get("chapter_title", "")
    return f"{ch} {title} {title} {d.get('text', '')}"


_bm25_cache: dict[str, tuple[list[str], BM25Okapi]] = {}


def get_bm25(docs: list[dict]) -> BM25Okapi:
    ids = [d["id"] for d in docs]
    sig = "|".join(ids)
    cached = _bm25_cache.get(sig)
    if cached is not None and cached[0] == ids:
        return cached[1]
    corpus = [tokenize(_field_text(d)) for d in docs]
    bm25 = BM25Okapi(corpus)
    _bm25_cache.clear()
    _bm25_cache[sig] = (ids, bm25)
    return bm25


def bm25_search(query: str, docs: list[dict], top_k: int, query_tokens: list[str] | None = None) -> list[ScoredChunk]:
    if not docs:
        return []
    bm25 = get_bm25(docs)
    toks = query_tokens if query_tokens is not None else tokenize(expand_query(query))
    scores = bm25.get_scores(toks)
    ranked = sorted(range(len(docs)), key=lambda i: float(scores[i]), reverse=True)[:top_k]
    return [ScoredChunk(docs[i]["id"], float(scores[i])) for i in ranked]


def distinctive_event_terms(query: str) -> list[str]:
    """问句里真正指向某一情节的词，不含荆州这类到处都有的词。"""
    expanded = expand_query(query)
    found: list[str] = []
    for key, aliases in EVENT_ALIASES.items():
        if key not in expanded and not any(alias in expanded for alias in aliases):
            continue
        for term in [key, *[alias for alias in aliases if len(alias) >= 2]]:
            if term not in _BROAD_TERMS and term not in found:
                found.append(term)
    for group in _DEATH_TERMS.values():
        for term in group:
            if term in expanded and term not in _BROAD_TERMS and term not in found:
                found.append(term)
    return found


def pin_event_hits(
    query: str,
    fused: list[ScoredChunk],
    sparse: list[ScoredChunk],
    docs: dict,
    keep: int,
) -> list[ScoredChunk]:
    """正文里写到该事件的 BM25 命中，即使向量分靠后也留在候选里。"""
    terms = distinctive_event_terms(query)
    head = list(fused[:keep])
    if not terms:
        return head
    have = {item.id for item in head}
    scores = {item.id: item.score for item in fused}
    added = 0
    for item in sparse:
        if added >= 4:
            break
        if item.id in have:
            continue
        doc = docs.get(item.id)
        if not doc:
            continue
        blob = f"{doc.get('chapter', '')} {doc.get('chapter_title', '')} {doc.get('text', '')}"
        if any(term in blob for term in terms):
            head.append(ScoredChunk(item.id, scores.get(item.id, 0.0)))
            have.add(item.id)
            added += 1
    return head


def prefer_event_hits(query: str, ranked: list[ScoredChunk], docs: dict) -> list[ScoredChunk]:
    """候选里已经有事件原文时，把它排到不含该事件的高分块前面。"""
    terms = distinctive_event_terms(query)
    if not terms or not ranked:
        return ranked

    def hit(item: ScoredChunk) -> bool:
        doc = docs.get(item.id, {})
        blob = f"{doc.get('chapter', '')} {doc.get('chapter_title', '')} {doc.get('text', '')}"
        return any(term in blob for term in terms)

    matched = [item for item in ranked if hit(item)]
    if not matched:
        return ranked
    top = max(item.score for item in ranked) or 1.0
    best_match = max(item.score for item in matched) or 1.0
    if best_match >= top:
        return ranked
    scale = (top * 1.01) / best_match
    adjusted = [ScoredChunk(item.id, item.score * scale if hit(item) else item.score) for item in ranked]
    adjusted.sort(key=lambda item: item.score, reverse=True)
    return adjusted


def title_match_boost(query: str, doc: dict) -> float:
    """事件词出现在回目标题里时加权。人名不再整章加权，避免华容道压过败走麦城。"""
    expanded = expand_query(query)
    title = f"{doc.get('chapter', '')} {doc.get('chapter_title', '')}"
    best = 1.0
    for key, aliases in EVENT_ALIASES.items():
        triggered = key in expanded or any(alias in expanded for alias in aliases)
        if not triggered:
            continue
        if key in title:
            best = max(best, 1.35)
        elif any(alias in title for alias in aliases if len(alias) >= 2 and alias not in _BROAD_TERMS):
            best = max(best, 1.22)
    for terms in _DEATH_TERMS.values():
        if any(term in expanded and term in title for term in terms):
            best = max(best, 1.3)
    return best


def rrf_fuse(rankings: Iterable[list[ScoredChunk]], k: int = 60, weights: list[float] | None = None) -> list[ScoredChunk]:
    """加权 RRF：alpha=1 只用向量，alpha=0 只用 BM25。"""
    fused: dict[str, float] = {}
    for ri, ranking in enumerate(rankings):
        w = weights[ri] if weights and ri < len(weights) else 1.0
        for rank, item in enumerate(ranking, start=1):
            fused[item.id] = fused.get(item.id, 0.0) + w / (k + rank)
    return [ScoredChunk(cid, score) for cid, score in sorted(fused.items(), key=lambda x: x[1], reverse=True)]


def local_rerank(query: str, candidates: list[ScoredChunk], docs: dict[str, dict], top_n: int) -> list[ScoredChunk]:
    """本地轻量重排：融合分归一化 + 查询词覆盖度，不调用任何外部服务。

    说明：这不是 Cross-Encoder。真正的 Cross-Encoder 会把「问题 + 候选」成对送进模型
    打相关性分；这里为保持完全本地化与低延迟，改用查询词在候选正文/标题中的实际覆盖度
    作为第二信号，重新排列已召回的候选。它只能调整已召回结果的顺序。
    """
    if not candidates:
        return []
    q_tokens = {t for t in tokenize(query) if len(t) >= 2}
    max_score = max(c.score for c in candidates) or 1.0
    rescored: list[ScoredChunk] = []
    for c in candidates:
        d = docs.get(c.id, {})
        text = f"{d.get('chapter', '')} {d.get('chapter_title', '')} {d.get('chapter_title', '')} {d.get('text', '')}"
        doc_tokens = set(tokenize(text))
        coverage = len(q_tokens & doc_tokens) / len(q_tokens) if q_tokens else 0.0
        value = 0.75 * (c.score / max_score) + 0.25 * coverage
        rescored.append(ScoredChunk(c.id, round(value, 6)))
    rescored.sort(key=lambda x: x.score, reverse=True)
    return rescored[:top_n]
