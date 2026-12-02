"""命令行入口：python scripts/ingest.py [--limit N] [--chunk-size N] [--dry-run]"""
import argparse, asyncio, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from app.chunking import iter_corpus_chunks  # noqa: E402

def dry_run(limit, chunk_size=None):
    count, chapters, sample = 0, set(), None
    for c in iter_corpus_chunks(chunk_size=chunk_size):
        if limit is not None and count >= limit:
            break
        count += 1; chapters.add(c.chapter)
        if sample is None: sample = c
    print(f"DRY RUN chunks={count} chapters={len(chapters)}")
    if sample:
        print(f"SAMPLE id={sample.id} chapter={sample.chapter} title={sample.chapter_title}")
        print(sample.text[:180])

async def main():
    p = argparse.ArgumentParser()
    p.add_argument("--limit", type=int, default=None)
    p.add_argument("--chunk-size", type=int, default=None)
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()
    if args.dry_run:
        dry_run(args.limit, args.chunk_size); return
    from app.ingest import run_ingest
    result = await run_ingest(args.limit, args.chunk_size, lambda msg: print(msg, flush=True))
    print(f"DONE written={result['written']} collection={result['collection']}")

if __name__ == "__main__":
    asyncio.run(main())
