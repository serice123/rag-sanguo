"""硅基流动 / Ollama OpenAI 兼容聊天接口。"""
import json
import re
from typing import Any, AsyncIterator

import httpx

from .config import get_settings

SYSTEM_PROMPT = """你是《三国演义》问答助手。只根据提供的原文片段回答，不要编造书里没有的情节。
回答用现代白话，简洁清楚。引用资料时用 [1] [2] 标出对应片段编号。如果资料不足，就直说资料里没提到。
若有近期对话，请承接上文指代，但事实仍只能来自本次原文资料。"""

REWRITE_SYSTEM = """你是《三国演义》问答系统的查询改写器。
根据对话历史，把用户最新问题改写成一句独立、完整、可直接检索的中文问句。
规则：
1. 消解「他/她/他们/这人/前者/后者」等指代，换成具体人名或事件名
2. 补全省略的主语、宾语与事件背景
3. 只输出改写后的问句，不要解释、不要引号、不要编号
4. 如果原问题已经完整独立（含完整人名与对象），原样输出或仅做轻微通顺化
5. 不要编造书中没有的人物或情节
6. 对话历史只用于补全指代与省略，绝不能用来“纠正”用户观点或改写事实立场
7. 反问/否定疑问句表肯定预期，必须保留用户原意与极性：
   - 「X不是Y吗」≈ 用户认为 X 是 Y，应改成「X是不是Y」或「X是否属于Y」，禁止改成「X是Z吗」
   - 「难道不是…」「不就是…吗」同理，不要翻成相反阵营/相反结论
8. 不要把用户问句里的国家、人物、事件替换成历史回答里出现过的另一个答案"""

HistoryTurn = dict[str, str]


def _headers(s) -> dict[str, str]:
    return {"Content-Type": "application/json", "Authorization": f"Bearer {s.api_key}"}


def _chat_url(s) -> str:
    return s.ollama_base_url.rstrip("/") + "/chat/completions"


def _trim_history(history: list[HistoryTurn] | None, max_msgs: int = 6) -> list[HistoryTurn]:
    if not history:
        return []
    cleaned: list[HistoryTurn] = []
    for item in history:
        role = str(item.get("role", "")).strip()
        content = str(item.get("content", "")).strip()
        if role not in ("user", "assistant") or not content:
            continue
        cleaned.append({"role": role, "content": content[:800]})
    return cleaned[-max_msgs:]


def format_history_block(history: list[HistoryTurn] | None, max_msgs: int = 4) -> str:
    """生成侧用：最近 2 轮（最多 4 条），助手答复截断以免占满上下文。"""
    turns = _trim_history(history, max_msgs)
    if not turns:
        return ""
    lines: list[str] = []
    for item in turns:
        label = "用户" if item["role"] == "user" else "助手"
        text = item["content"]
        if item["role"] == "assistant" and len(text) > 280:
            text = text[:280] + "…"
        lines.append(f"{label}：{text}")
    return "近期对话：\n" + "\n".join(lines) + "\n\n"


def build_prompt(
    query: str,
    chunks: list[dict[str, Any]],
    history: list[HistoryTurn] | None = None,
) -> str:
    refs = "\n\n".join(
        f"[{i}] {c.get('chapter', '')} {c.get('chapter_title', '')}\n{c['text']}"
        for i, c in enumerate(chunks, start=1)
    )
    hist = format_history_block(history, max_msgs=4)
    return f"{hist}用户问题：{query}\n\n原文资料：\n{refs}\n\n请回答："


def _clean_rewrite(text: str, fallback: str) -> str:
    line = (text or "").strip()
    if not line:
        return fallback
    line = re.sub(r'^["「『]|["」』]$', "", line.strip())
    line = line.splitlines()[0].strip()
    # 去掉偶发的「改写：」前缀
    line = re.sub(r"^(改写后的问句|改写|输出)[:：]\s*", "", line)
    return line[:200] if line else fallback


_COREF_CUES = re.compile(
    r"(他|她|他们|她们|这人|此人|前者|后者|那人|其|该人|"
    r"后来呢|之后呢|然后呢|还有呢|呢？|呢\?|"
    r"刚才说的|上面说的|前面那个|这个人)"
)


def needs_history_rewrite(query: str) -> bool:
    """问句已自带完整对象、无明显指代/省略时，不必再调改写模型。"""
    q = (query or "").strip()
    if not q:
        return False
    return bool(_COREF_CUES.search(q))


async def rewrite_with_history(
    query: str,
    history: list[HistoryTurn] | None,
    model: str | None = None,
) -> str:
    """把多轮指代消解成独立检索问句；无历史、无需消解或失败时回退原句。"""
    q = query.strip()
    turns = _trim_history(history, max_msgs=6)
    if not turns or not needs_history_rewrite(q):
        return q

    s = get_settings()
    hist_text = "\n".join(
        ("用户" if t["role"] == "user" else "助手") + "：" + t["content"]
        for t in turns
    )
    user_prompt = (
        f"对话历史：\n{hist_text}\n\n"
        f"最新问题：{q}\n\n"
        "要求：只消解指代与省略；保留用户原意和极性；"
        "反问句「不是…吗」按肯定预期改写；禁止用历史答案替换用户提到的国家/人物。\n"
        "请输出改写后的独立问句："
    )
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.post(
                _chat_url(s),
                headers=_headers(s),
                json={
                    "model": model or s.llm_model,
                    "messages": [
                        {"role": "system", "content": REWRITE_SYSTEM},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.1,
                    "max_tokens": 120,
                },
            )
            resp.raise_for_status()
            data = resp.json()
        raw = data["choices"][0]["message"]["content"]
        return _clean_rewrite(raw, q)
    except Exception:
        return q


async def generate_answer(
    query: str,
    chunks: list[dict[str, Any]],
    temperature: float = 0.6,
    model: str | None = None,
    history: list[HistoryTurn] | None = None,
) -> str:
    s = get_settings()
    async with httpx.AsyncClient(timeout=600) as client:
        resp = await client.post(
            _chat_url(s),
            headers=_headers(s),
            json={
                "model": model or s.llm_model,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": build_prompt(query, chunks, history)},
                ],
                "temperature": temperature,
            },
        )
        resp.raise_for_status()
        data = resp.json()
    return data["choices"][0]["message"]["content"]


async def generate_stream(
    query: str,
    chunks: list[dict[str, Any]],
    temperature: float = 0.6,
    model: str | None = None,
    history: list[HistoryTurn] | None = None,
) -> AsyncIterator[str]:
    s = get_settings()
    async with httpx.AsyncClient(timeout=600) as client:
        async with client.stream(
            "POST",
            _chat_url(s),
            headers=_headers(s),
            json={
                "model": model or s.llm_model,
                "messages": [
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": build_prompt(query, chunks, history)},
                ],
                "temperature": temperature,
                "stream": True,
            },
        ) as resp:
            resp.raise_for_status()
            async for line in resp.aiter_lines():
                if not line.startswith("data: "):
                    continue
                payload = line[6:].strip()
                if payload == "[DONE]":
                    break
                delta = json.loads(payload)["choices"][0]["delta"].get("content", "")
                if delta:
                    yield delta
