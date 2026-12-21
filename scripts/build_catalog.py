"""扫描 lib/*/meta.json 并生成书架索引 catalog.json（仅依赖 Python 标准库）。"""
import json
import sys
from datetime import datetime
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
LIB_DIR = ROOT / "lib"
OUT_PATH = ROOT / "catalog.json"

ALLOWED_TYPES = {"app", "markdown", "external"}


def normalize_entry(entry: str, slug: str) -> str:
    clean = entry.strip()
    while clean.startswith("./"):
        clean = clean[2:]
    if not clean or clean.startswith("/") or "\\" in clean or ".." in clean.split("/"):
        raise ValueError(f"[{slug}] 非法 entry 路径: {entry}")
    return clean


def build_entry_url(slug: str, item_type: str, meta: dict) -> str:
    if item_type == "external":
        url = str(meta.get("externalUrl") or "").strip()
        if not (url.startswith("https://") or url.startswith("http://")):
            raise ValueError(f"[{slug}] external 类型必须提供 http/https 的 externalUrl")
        return url

    entry = str(meta.get("entry") or ("./content.md" if item_type == "markdown" else "./index.html"))
    clean_entry = normalize_entry(entry, slug)

    if item_type == "markdown":
        title = str(meta.get("title") or slug).strip()
        src_rel = f"../../lib/{slug}/{clean_entry}"
        return f"./viewers/md/?src={quote(src_rel, safe='/.')}&title={quote(title, safe='')}&slug={quote(slug, safe='')}"

    return f"./lib/{quote(slug, safe='')}/{quote(clean_entry, safe='/')}"


def main():
    if not LIB_DIR.is_dir():
        print(f"[ERROR] 未找到目录: {LIB_DIR}", file=sys.stderr)
        sys.exit(1)

    items = []
    for meta_path in sorted(LIB_DIR.glob("*/meta.json")):
        slug = meta_path.parent.name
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
            url = build_entry_url(slug, item_type, meta)
        except ValueError as exc:
            print(f"[ERROR] {exc}", file=sys.stderr)
            sys.exit(1)

        # 验证本地入口文件存在且不越出专题目录
        if item_type in ("app", "markdown"):
            entry = str(meta.get("entry") or ("./content.md" if item_type == "markdown" else "./index.html"))
            clean_entry = normalize_entry(entry, slug)
            base_dir = meta_path.parent.resolve()
            target_file = (base_dir / clean_entry).resolve()
            if not target_file.is_relative_to(base_dir) or not target_file.is_file():
                print(f"[ERROR] [{slug}] 找不到合法入口文件: {target_file}", file=sys.stderr)
                sys.exit(1)

        updated = str(meta.get("updated") or "").strip()
        if not updated:
            updated = datetime.fromtimestamp(meta_path.stat().st_mtime).strftime("%Y-%m-%d")

        tags = meta.get("tags") if isinstance(meta.get("tags"), list) else []
        items.append(
            {
                "slug": slug,
                "title": title,
                "category": category,
                "summary": str(meta.get("summary") or "").strip(),
                "tags": [str(t).strip() for t in tags if str(t).strip()],
                "type": item_type,
                "url": url,
                "updated": updated,
                "pinned": bool(meta.get("pinned", False)),
                "order": int(meta["order"]) if isinstance(meta.get("order"), int) else 999,
                "stats": str(meta.get("stats") or "").strip(),
            }
        )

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
