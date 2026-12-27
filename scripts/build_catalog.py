"""扫描 lib/*/meta.json 并生成统一知识包索引 catalog.json（仅依赖 Python 标准库）。"""
import json
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
LIB_DIR = ROOT / "lib"
OUT_PATH = ROOT / "catalog.json"

ALLOWED_TYPES = {"app", "markdown", "external"}
ALLOWED_ENGINES = {"corpus", "anthology", "markdown", "embed", "external"}


def normalize_rel_path(raw: str, slug: str, field_name: str = "entry") -> str:
    clean = str(raw or "").strip()
    while clean.startswith("./"):
        clean = clean[2:]
    clean = clean.rstrip("/")
    if not clean or clean.startswith("/") or "\\" in clean or ".." in clean.split("/"):
        raise ValueError(f"[{slug}] 非法 {field_name} 路径: {raw}")
    return clean


def resolve_engine(meta: dict, item_type: str, slug: str) -> str:
    raw_engine = str(meta.get("engine") or "").strip().lower()
    if raw_engine:
        if raw_engine not in ALLOWED_ENGINES:
            raise ValueError(f"[{slug}] 非法 engine: {raw_engine}（须为 {sorted(ALLOWED_ENGINES)}）")
        return raw_engine
    if item_type == "markdown":
        return "markdown"
    if item_type == "external":
        return "external"
    return "embed"


def build_entry_url(slug: str, item_type: str, engine: str, meta: dict) -> str:
    if engine == "external" or item_type == "external":
        url = str(meta.get("externalUrl") or "").strip()
        if not (url.startswith("https://") or url.startswith("http://")):
            raise ValueError(f"[{slug}] external 类型必须提供 http/https 的 externalUrl")
        return url

    if engine in ("corpus", "anthology"):
        return f"/kb/{quote(slug, safe='')}"

    if engine == "markdown":
        entry = str(meta.get("entry") or "./content.md")
        clean_entry = normalize_rel_path(entry, slug, "entry")
        title = str(meta.get("title") or slug).strip()
        src_rel = f"../../lib/{slug}/{clean_entry}"
        return f"./viewers/md/?src={quote(src_rel, safe='/.')}&title={quote(title, safe='')}&slug={quote(slug, safe='')}"

    # embed
    return f"/kb/{quote(slug, safe='')}"


def main():
    if not LIB_DIR.is_dir():
        print(f"[ERROR] 未找到目录: {LIB_DIR}", file=sys.stderr)
        sys.exit(1)

    items = []
    for meta_path in sorted(LIB_DIR.glob("*/meta.json")):
        slug = meta_path.parent.name
        base_dir = meta_path.parent.resolve()
        try:
            meta = json.loads(meta_path.read_text(encoding="utf8"))
        except Exception as exc:
            print(f"[ERROR] 无法解析 {meta_path}: {exc}", file=sys.stderr)
            sys.exit(1)

        title = str(meta.get("title") or "").strip()
        category = str(meta.get("category") or "").strip()
        item_type = str(meta.get("type") or "").strip()
        if not title or not category or item_type not in ALLOWED_TYPES:
            print(
                f"[ERROR] {meta_path} 缺少合法必填字段（title/category/type，type 须为 {sorted(ALLOWED_TYPES)}）",
                file=sys.stderr,
            )
            sys.exit(1)

        try:
            engine = resolve_engine(meta, item_type, slug)
            url = build_entry_url(slug, item_type, engine, meta)
        except ValueError as exc:
            print(f"[ERROR] {exc}", file=sys.stderr)
            sys.exit(1)

        entry_path = ""
        data_base = ""

        try:
            if engine in ("corpus", "anthology"):
                raw_data_base = str(meta.get("dataBase") or "./data")
                clean_data_base = normalize_rel_path(raw_data_base, slug, "dataBase")
                data_dir = (base_dir / clean_data_base).resolve()
                index_file = (data_dir / "index.json").resolve()
                if not data_dir.is_relative_to(base_dir) or not index_file.is_file():
                    print(f"[ERROR] [{slug}] {engine} 知识包缺少合法索引文件: {index_file}", file=sys.stderr)
                    sys.exit(1)
                data_base = f"/lib/{slug}/{clean_data_base}"
                if meta.get("entry"):
                    clean_entry = normalize_rel_path(str(meta["entry"]), slug, "entry")
                    target_file = (base_dir / clean_entry).resolve()
                    if not target_file.is_relative_to(base_dir) or not target_file.is_file():
                        print(f"[ERROR] [{slug}] 找不到合法入口文件: {target_file}", file=sys.stderr)
                        sys.exit(1)
                    entry_path = clean_entry
            elif engine in ("embed", "markdown"):
                default_entry = "./content.md" if engine == "markdown" else "./index.html"
                clean_entry = normalize_rel_path(str(meta.get("entry") or default_entry), slug, "entry")
                target_file = (base_dir / clean_entry).resolve()
                if not target_file.is_relative_to(base_dir) or not target_file.is_file():
                    print(f"[ERROR] [{slug}] 找不到合法入口文件: {target_file}", file=sys.stderr)
                    sys.exit(1)
                entry_path = clean_entry
        except ValueError as exc:
            print(f"[ERROR] {exc}", file=sys.stderr)
            sys.exit(1)

        updated = str(meta.get("updated") or "").strip()
        if not updated:
            updated = datetime.fromtimestamp(meta_path.stat().st_mtime).strftime("%Y-%m-%d")

        tags = meta.get("tags") if isinstance(meta.get("tags"), list) else []
        record = {
            "slug": slug,
            "title": title,
            "category": category,
            "summary": str(meta.get("summary") or "").strip(),
            "tags": [str(t).strip() for t in tags if str(t).strip()],
            "type": item_type,
            "engine": engine,
            "url": url,
            "updated": updated,
            "pinned": bool(meta.get("pinned", False)),
            "order": int(meta["order"]) if isinstance(meta.get("order"), int) else 999,
            "stats": str(meta.get("stats") or "").strip(),
        }
        if entry_path:
            record["entryPath"] = entry_path
        if data_base:
            record["dataBase"] = data_base
        if isinstance(meta.get("corpus"), dict):
            record["corpus"] = meta["corpus"]

        items.append(record)

    items.sort(key=lambda x: (0 if x["pinned"] else 1, x["order"], -int(x["updated"].replace("-", "")[:8] or "0"), x["slug"]))
    payload = {
        "generatedAt": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "count": len(items),
        "items": items,
    }
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    print(f"Generated {OUT_PATH} ({len(items)} items)")


if __name__ == "__main__":
    main()
