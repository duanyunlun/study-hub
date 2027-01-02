#!/usr/bin/env python3
"""全库排版与数据规范化清洗脚本（保留全部ID、分类体系与权威正文内容）。

针对四个语料知识包（gd-yuwen、tang-song-shici、modern-chinese-history、proletarian-library）：
1. 统一换行符与空白：清除行尾空格、\r、多余连续空行（\n{3,} -> \n\n）、以及正文硬编码全角缩进（\u3000\u3000）。
2. 修复明显标点与书名号缺陷：。。 -> 。、，， -> ，、；； -> ；、《《...》》 规范化、句尾多余逗号/顿号。
3. gd-yuwen：移除首行重复的【篇名】占位行，修复 w1041 等孤立括号，去重 g 词条。
4. tang-song-shici：清理 g / tr 结尾残缺标点（。， / 、 / ， / 孤立冒号项），去重完全相同的 g 词条。
5. proletarian-library：移除误抓电影页 pl0147（《影片《罗莎·卢森堡》》），修复双书名号标题，
   去掉 354 篇正文首行与文章标题完全重复的冗余标题行，将单换行散文规范为空行分段，修复注脚开头多余逗号。
6. modern-chinese-history：保持 12cf460 分类与 52.6 万字不变，规范行尾空白与列表符号（• -> · ）。
7. 更新各包 meta.json 的 updated 与 stats，触发前端 Cache API 版本自动失效。
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB_DIR = ROOT / "lib"
TODAY = datetime.now().strftime("%Y-%m-%d")


def norm_title_cmp(s: str) -> str:
    return re.sub(r"[《》〈〉\[\]【】（）()\d\s·•.,，。：:？！?!—\-]", "", s).lower()


def clean_ws_and_lines(text: str, strip_fw_indent: bool = True) -> str:
    if not text:
        return ""
    s = text.replace("\r\n", "\n").replace("\r", "\n").replace("\t", "  ").replace("\ufffd", "")
    lines = []
    for raw in s.split("\n"):
        ln = raw.rstrip(" \t\u3000")
        if strip_fw_indent:
            ln = re.sub(r"^[\u3000 ]{2,}", "", ln)
        else:
            ln = ln.lstrip(" ")
        lines.append(ln)
    s = "\n".join(lines)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def fix_dup_punct(text: str) -> str:
    s = text
    s = re.sub(r"。{2,}", "。", s)
    s = re.sub(r"，{2,}", "，", s)
    s = re.sub(r"；{2,}", "；", s)
    s = re.sub(r"：{2,}", "：", s)
    s = s.replace("。，", "。").replace("。、", "。").replace("！，", "！").replace("？，", "？")
    s = s.replace(";;", "；")
    return s


def dedup_gloss(gloss: list) -> tuple[list, int]:
    if not isinstance(gloss, list):
        return [], 0
    out = []
    seen_kv = set()
    removed = 0
    for pair in gloss:
        if not isinstance(pair, list) or len(pair) < 2:
            removed += 1
            continue
        k = str(pair[0]).strip()
        v = str(pair[1]).strip()
        if not k or not v:
            removed += 1
            continue
        # 清理常见结尾残缺标点
        v = fix_dup_punct(v)
        v = re.sub(r"^[，、；：,:;]\s*", "", v)
        if v.endswith(("，", "、")):
            v = v[:-1] + "。"
        key = (k, v)
        if key in seen_kv:
            removed += 1
            continue
        # 若解释文本与先前某条完全相同，跳过重复解释
        if any(prev[1] == v for prev in out):
            removed += 1
            continue
        seen_kv.add(key)
        out.append([k, v])
    return out, removed


def clean_nested_bookmarks_title(title: str) -> str:
    # 〔意〕莱·巴索《《罗莎·卢森堡的革命辩证法》（摘录）》（1969年） -> 〔意〕莱·巴索《罗莎·卢森堡的革命辩证法》（摘录）（1969年）
    if "《《" in title and "》》" in title:
        title = title.replace("《《", "《").replace("》》", "》")
    return re.sub(r"\s{2,}", " ", title).strip()


def update_pack_meta(slug: str, count_override: int | None = None) -> None:
    meta_path = LIB_DIR / slug / "meta.json"
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    meta["updated"] = TODAY
    if count_override is not None:
        meta["stats"] = f"{count_override:,} 篇"
        if "summary" in meta:
            meta["summary"] = re.sub(r"共\s*469\s*篇", f"共 {count_override} 篇", meta["summary"])
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def build_uid_map(idx: dict) -> dict[str, str]:
    """Return workId -> title mapping using the same UID logic as packIndex.ts."""
    wid_to_title: dict[str, str] = {}
    lmap = idx.get("lessonMap") or {}
    for gr in idx.get("curriculum", []):
        type_counts: dict[str, int] = {}
        type_seen: dict[str, int] = {}
        for c in gr.get("categories", []):
            type_counts[c["type"]] = type_counts.get(c["type"], 0) + 1
        for c in gr.get("categories", []):
            occ = type_seen.get(c["type"], 0)
            type_seen[c["type"]] = occ + 1
            for i, title in enumerate(c.get("items", [])):
                uid = (
                    f"{gr['id']}_{c['type']}_{i}"
                    if type_counts[c["type"]] == 1
                    else f"{gr['id']}_{c['type']}_{occ}_{i}"
                )
                wid = lmap.get(uid)
                if wid:
                    wid_to_title[wid] = title
    return wid_to_title


def clean_gd_yuwen() -> None:
    d = LIB_DIR / "gd-yuwen" / "data"
    idx = json.loads((d / "index.json").read_text(encoding="utf-8"))
    wid_to_title = build_uid_map(idx)
    fixed_t = fixed_g = 0
    for f in sorted(d.glob("*.json")):
        if f.name == "index.json":
            continue
        chunk = json.loads(f.read_text(encoding="utf-8"))
        changed = False
        for wid, w in chunk.items():
            orig_t = w.get("t") or ""
            t = clean_ws_and_lines(orig_t, strip_fw_indent=True)
            t = fix_dup_punct(t)
            # 修正 w1041 孤立右括号及错字
            if wid == "w1041":
                t = t.replace("等待久了……）", "等待久了……").replace("禁锢着种一子", "禁锢着种子")
            # 移除首行重复的【篇名】
            lines = t.split("\n")
            title = wid_to_title.get(wid, "")
            if lines and re.match(r"^【[^】]+】$", lines[0].strip()):
                inner = lines[0].strip()[1:-1]
                if title and norm_title_cmp(inner) == norm_title_cmp(title):
                    lines = lines[1:]
                    while lines and not lines[0].strip():
                        lines.pop(0)
                    t = "\n".join(lines)
            if t != orig_t:
                w["t"] = t
                fixed_t += 1
                changed = True
            if w.get("tr"):
                ntr = fix_dup_punct(clean_ws_and_lines(w["tr"], strip_fw_indent=True))
                if ntr != w["tr"]:
                    w["tr"] = ntr
                    changed = True
            if w.get("bg"):
                nbg = fix_dup_punct(clean_ws_and_lines(w["bg"], strip_fw_indent=True))
                if nbg != w["bg"]:
                    w["bg"] = nbg
                    changed = True
            if "g" in w:
                ng, rem = dedup_gloss(w["g"])
                if ng != w["g"]:
                    w["g"] = ng
                    fixed_g += max(rem, 1)
                    changed = True
        if changed:
            f.write_text(json.dumps(chunk, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    update_pack_meta("gd-yuwen")
    print(f"[gd-yuwen] fixed_t={fixed_t}, fixed_g={fixed_g}")


def clean_tang_song() -> None:
    d = LIB_DIR / "tang-song-shici" / "data"
    fixed_t = fixed_g = fixed_tr = 0
    for f in sorted(d.glob("*.json")):
        if f.name == "index.json":
            continue
        chunk = json.loads(f.read_text(encoding="utf-8"))
        changed = False
        for wid, w in chunk.items():
            orig_t = w.get("t") or ""
            t = clean_ws_and_lines(orig_t, strip_fw_indent=True)
            t = fix_dup_punct(t)
            if t != orig_t:
                w["t"] = t
                fixed_t += 1
                changed = True
            if w.get("tr"):
                ntr = fix_dup_punct(clean_ws_and_lines(w["tr"], strip_fw_indent=True))
                if ntr.endswith(("，", "、")):
                    ntr = ntr[:-1] + "。"
                if ntr != w["tr"]:
                    w["tr"] = ntr
                    fixed_tr += 1
                    changed = True
            if w.get("bg"):
                nbg = fix_dup_punct(clean_ws_and_lines(w["bg"], strip_fw_indent=True))
                if nbg != w["bg"]:
                    w["bg"] = nbg
                    changed = True
            if "g" in w:
                cleaned_g = []
                for pair in (w["g"] or []):
                    if not isinstance(pair, list) or len(pair) < 2:
                        continue
                    k = str(pair[0]).strip()
                    v = str(pair[1]).strip()
                    # 去掉末尾截断残留的“词：”片段（如“摩苍弯：”）
                    v = re.sub(r"[。；，]\s*[\u4e00-\u9fff]{1,6}[：:]\s*$", "。", v)
                    if v.endswith(("：", ":")):
                        v = v.rstrip("：:").strip()
                    cleaned_g.append([k, v])
                ng, rem = dedup_gloss(cleaned_g)
                if ng != w["g"]:
                    w["g"] = ng
                    fixed_g += max(rem, 1)
                    changed = True
        if changed:
            f.write_text(json.dumps(chunk, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    update_pack_meta("tang-song-shici")
    print(f"[tang-song-shici] fixed_t={fixed_t}, fixed_tr={fixed_tr}, fixed_g={fixed_g}")


def clean_modern_history() -> None:
    d = LIB_DIR / "modern-chinese-history" / "data"
    fixed_t = 0
    for f in sorted(d.glob("*.json")):
        if f.name == "index.json":
            continue
        chunk = json.loads(f.read_text(encoding="utf-8"))
        changed = False
        for wid, w in chunk.items():
            orig_t = w.get("t") or ""
            t = clean_ws_and_lines(orig_t, strip_fw_indent=True)
            t = fix_dup_punct(t)
            # 统一无序圆点符号
            t = re.sub(r"(?m)^•\s+", "· ", t)
            if t != orig_t:
                w["t"] = t
                fixed_t += 1
                changed = True
            if w.get("tr"):
                ntr = fix_dup_punct(clean_ws_and_lines(w["tr"], strip_fw_indent=True))
                if ntr != w["tr"]:
                    w["tr"] = ntr
                    changed = True
            if w.get("bg"):
                nbg = fix_dup_punct(clean_ws_and_lines(w["bg"], strip_fw_indent=True))
                if nbg != w["bg"]:
                    w["bg"] = nbg
                    changed = True
            if "g" in w:
                ng, _ = dedup_gloss(w["g"])
                if ng != w["g"]:
                    w["g"] = ng
                    changed = True
        if changed:
            f.write_text(json.dumps(chunk, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    update_pack_meta("modern-chinese-history")
    print(f"[modern-chinese-history] fixed_t={fixed_t}")


def clean_proletarian_library() -> None:
    d = LIB_DIR / "proletarian-library" / "data"
    idx_path = d / "index.json"
    idx = json.loads(idx_path.read_text(encoding="utf-8"))

    # 1. 安全移除误抓的电影条目 pl0147（影片《罗莎·卢森堡》），并修复标题双书名号
    new_lesson_map: dict[str, str] = {}
    old_lesson_map = idx.get("lessonMap") or {}
    removed_pl0147 = False
    for gr in idx.get("curriculum", []):
        gid = gr["id"]
        type_counts: dict[str, int] = {}
        type_seen: dict[str, int] = {}
        for c in gr.get("categories", []):
            type_counts[c["type"]] = type_counts.get(c["type"], 0) + 1
        for c in gr.get("categories", []):
            occ = type_seen.get(c["type"], 0)
            type_seen[c["type"]] = occ + 1
            new_items = []
            for i, title in enumerate(c.get("items", [])):
                uid = (
                    f"{gid}_{c['type']}_{i}"
                    if type_counts[c["type"]] == 1
                    else f"{gid}_{c['type']}_{occ}_{i}"
                )
                wid = old_lesson_map.get(uid, "")
                if wid == "pl0147":
                    removed_pl0147 = True
                    continue
                new_idx = len(new_items)
                clean_title = clean_nested_bookmarks_title(title)
                new_items.append(clean_title)
                new_uid = (
                    f"{gid}_{c['type']}_{new_idx}"
                    if type_counts[c["type"]] == 1
                    else f"{gid}_{c['type']}_{occ}_{new_idx}"
                )
                if wid:
                    new_lesson_map[new_uid] = wid
            c["items"] = new_items
        gr["categories"] = [c for c in gr["categories"] if c["items"]]

    idx["lessonMap"] = new_lesson_map
    if "meta" in idx and "pl0147" in idx["meta"]:
        del idx["meta"]["pl0147"]
    idx_path.write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # 2. 清洗各作家 JSON 正文、标题重复首行、硬缩进、单换行分段与脚注
    wid_to_title = build_uid_map(idx)
    fixed_t = fixed_g = stripped_titles = 0
    total_count = 0

    for f in sorted(d.glob("*.json")):
        if f.name == "index.json":
            continue
        chunk = json.loads(f.read_text(encoding="utf-8"))
        changed = False
        if "pl0147" in chunk:
            del chunk["pl0147"]
            changed = True
        for wid, w in chunk.items():
            total_count += 1
            orig_t = w.get("t") or ""
            t = clean_ws_and_lines(orig_t, strip_fw_indent=True)
            t = fix_dup_punct(t)
            t = t.replace("《《", "《").replace("》》", "》")

            # 移除正文首行与篇名完全重复的冗余标题
            lines = t.split("\n")
            title = wid_to_title.get(wid, "")
            if lines and title:
                first_cmp = norm_title_cmp(lines[0])
                title_cmp = norm_title_cmp(title)
                if first_cmp and title_cmp and (
                    first_cmp == title_cmp
                    or (len(title_cmp) >= 4 and len(first_cmp) <= len(title_cmp) + 6 and first_cmp.startswith(title_cmp))
                ):
                    lines = lines[1:]
                    while lines and not lines[0].strip():
                        lines.pop(0)
                    t = "\n".join(lines)
                    stripped_titles += 1

            # 对原本只有单换行的长散文统一升格为段落空行 \n\n
            if "\n" in t and "\n\n" not in t:
                t = "\n\n".join(ln.strip() for ln in t.split("\n") if ln.strip())

            # 清理行首无序 * 标记（仅当后面是空格）
            t = re.sub(r"(?m)^\*\s+", "· ", t)
            # 统一多余空行
            t = re.sub(r"\n{3,}", "\n\n", t).strip()

            if t != orig_t:
                w["t"] = t
                fixed_t += 1
                changed = True
            if w.get("tr"):
                ntr = fix_dup_punct(clean_ws_and_lines(w["tr"], strip_fw_indent=True))
                if ntr != w["tr"]:
                    w["tr"] = ntr
                    changed = True
            if w.get("bg"):
                nbg = fix_dup_punct(clean_ws_and_lines(w["bg"], strip_fw_indent=True))
                if nbg != w["bg"]:
                    w["bg"] = nbg
                    changed = True
            if "g" in w:
                cleaned_g = []
                for pair in (w["g"] or []):
                    if not isinstance(pair, list) or len(pair) < 2:
                        continue
                    k = str(pair[0]).strip()
                    v = re.sub(r"^[，、；：,:;]\s*", "", str(pair[1]).strip())
                    cleaned_g.append([k, v])
                ng, rem = dedup_gloss(cleaned_g)
                if ng != w["g"]:
                    w["g"] = ng
                    fixed_g += max(rem, 1)
                    changed = True
        if changed:
            f.write_text(json.dumps(chunk, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    update_pack_meta("proletarian-library", count_override=total_count)
    print(
        f"[proletarian-library] total={total_count}, removed_pl0147={removed_pl0147}, "
        f"stripped_dup_titles={stripped_titles}, fixed_t={fixed_t}, fixed_g={fixed_g}"
    )


def main() -> None:
    clean_gd_yuwen()
    clean_tang_song()
    clean_modern_history()
    clean_proletarian_library()
    print("All 4 corpus packs cleaned and meta.json updated to", TODAY)


if __name__ == "__main__":
    main()
