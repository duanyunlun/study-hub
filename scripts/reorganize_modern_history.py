"""仅使用仓库中的近现代史分片重建十章索引；可在新旧索引上重复执行。"""

import json
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

from modern_history_overviews_p1 import OVERVIEWS_P1
from modern_history_overviews_p2 import OVERVIEWS_P2
from modern_history_taxonomy import (
    CHAPTER_GROUP_ORDER, OVERVIEW_LABEL, TOP_CATEGORIES, classify_history_item, date_key,
)

PACK = Path(__file__).resolve().parents[1] / "lib" / "modern-chinese-history"
DATA = PACK / "data"
OVERVIEWS = {**OVERVIEWS_P1, **OVERVIEWS_P2}


def lesson_keys(cid, categories):
    """与 packIndex.ts 一致：只有本章内同类型的多个分组需要出现序号。"""
    counts = Counter(cat["type"] for cat in categories)
    seen = Counter()
    for cat in categories:
        kind = cat["type"]
        prefix = f"{cid}_{kind}"
        if counts[kind] > 1:
            prefix += f"_{seen[kind]}"
        seen[kind] += 1
        for idx, title in enumerate(cat["items"]):
            yield f"{prefix}_{idx}", kind, title


def main():
    index = json.loads((DATA / "index.json").read_text(encoding="utf-8"))
    meta = json.loads((PACK / "meta.json").read_text(encoding="utf-8"))
    chapters = sorted(index["curriculum"], key=lambda ch: ch["id"])
    if [ch["id"] for ch in chapters] != list(CHAPTER_GROUP_ORDER):
        raise ValueError("章节与十章蓝图不一致")

    grouped = {cid: defaultdict(list) for cid in CHAPTER_GROUP_ORDER}
    for chapter in chapters:
        cid = chapter["id"]
        source = json.loads((DATA / f"{cid}.json").read_text(encoding="utf-8"))
        replaced = 0
        for uid, kind, title in lesson_keys(cid, chapter["categories"]):
            work = source.pop(index["lessonMap"][uid])
            if kind == "综述要点" or "本章综述与要点" in title or "本章综述要点" in title:
                replaced += 1
                continue
            # 两章年代交叠时按主题分：局部抗战不属于苏区反“围剿”。
            target = cid
            if cid == "ch05" and title.startswith(("九一八事变", "一二八事变", "《塘沽协定》")):
                target = "ch06"
            elif cid == "ch08" and title.endswith("（1977）"):
                target = "ch09"
            group = classify_history_item(target, title, work["a"], work["t"])
            grouped[target][group].append((title, work))
        if source or replaced != 1:
            raise ValueError(f"{cid} 未索引条目 {len(source)}，综述数 {replaced}")
        overview = OVERVIEWS[cid].copy()
        grouped[cid]["综述要点", OVERVIEW_LABEL].append((overview.pop("title"), overview))

    lesson_map = {}
    work_meta = {}
    shards = {}
    chars = 0
    for chapter in chapters:
        cid = chapter["id"]
        categories = []
        works = []
        for kind, label in CHAPTER_GROUP_ORDER[cid]:
            entries = grouped[cid].pop((kind, label), [])
            if not entries:
                continue
            entries.sort(key=lambda pair: date_key(pair[0], pair[1]["a"]))
            categories.append({"type": kind, "label": label, "items": [t for t, _ in entries]})
            works.extend(work for _, work in entries)
        if grouped[cid]:
            raise ValueError(f"{cid} 存在蓝图外分组：{list(grouped[cid])}")
        chapter["categories"] = categories
        shard = {}
        for (uid, _, _), work in zip(lesson_keys(cid, categories), works):
            wid = f"mh{len(lesson_map) + 1:04d}"
            lesson_map[uid] = wid
            work_meta[wid] = [work["a"], 1]
            shard[wid] = work
            chars += len(work["t"])
        shards[cid] = shard

    count = len(lesson_map)
    if count != len(index["lessonMap"]):
        raise ValueError("重组前后篇目数量不一致")
    index.update(curriculum=chapters, lessonMap=lesson_map, meta=work_meta)
    meta["corpus"]["categories"] = TOP_CATEGORIES
    meta["stats"] = f"{count} 专题 · 约 {chars / 10000:.1f} 万字"
    summary = meta["summary"].split("，共 ", 1)[0]
    meta["summary"] = f"{summary}，共 {count} 个权威专题与原始文献（正文 {chars:,} 字）。"
    meta["updated"] = date.today().isoformat()

    for name, data in {**shards, "index": index}.items():
        (DATA / f"{name}.json").write_text(
            json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
    (PACK / "meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"{len(chapters)} chapters, {count} entries, {chars:,} body chars")


if __name__ == "__main__":
    main()
