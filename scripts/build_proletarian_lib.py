#!/usr/bin/env python3
"""构建《无产阶级文库（按经典人物分）》语料知识包：lib/proletarian-library/data/。

数据源：
1. 中文马克思主义文库 https://www.marxists.org/chinese/（马、恩、列、斯、普列汉诺夫、卢森堡、葛兰西、李大钊、周恩来、刘少奇）
   - 原始 HTML 缓存于 /tmp/study_hub_etl/marxists/pages/
   - 兼容 UTF-8 / GB18030 / GBK，统一输出 UTF-8 JSON
   - 严格排除非本人原著的文革批判材料（如 liushaoqi/1967/）与传记外文评述
2. 《毛泽东选集》第一至第五卷官方人民出版社版（/tmp/study_hub_etl/mao_selected/001..005-*，严格排除 006/007 卷）
3. worksData.js（37 篇核心《毛选》权威导读要点、版本说明与原著注释合并）
"""

from __future__ import annotations

import concurrent.futures
import hashlib
import html
import json
import re
import subprocess
import urllib.request
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "lib" / "proletarian-library"
DATA_DIR = OUT_DIR / "data"
IDX_CACHE = Path("/tmp/study_hub_etl/marxists/idx")
PAGE_CACHE = Path("/tmp/study_hub_etl/marxists/pages")
MAO_DIR = Path("/tmp/study_hub_etl/mao_selected")
WORKS_JS = Path("/tmp/study_hub_etl/history/worksData.js")

MAX_TEXT_CHARS = 38000  # 超长经典单篇在自然段落处截断并注明节选/待续，保证浏览顺滑与分片 < 4MB

AUTHOR_GROUPS = [
    ("founders", "国际共运奠基人与导师", "marx", "卡尔·马克思"),
    ("founders", "国际共运奠基人与导师", "engels", "弗里德里希·恩格斯"),
    ("founders", "国际共运奠基人与导师", "marx_engels", "马克思・恩格斯合著"),
    ("founders", "国际共运奠基人与导师", "lenin", "弗拉基米尔·列宁"),
    ("founders", "国际共运奠基人与导师", "stalin", "约瑟夫·斯大林"),
    ("intl_theorists", "国际共运重要理论家", "plekhanov", "格奥尔基·普列汉诺夫"),
    ("intl_theorists", "国际共运重要理论家", "luxemburg", "罗莎·卢森堡"),
    ("intl_theorists", "国际共运重要理论家", "gramsci", "安东尼奥·葛兰西"),
    ("china_classics", "中国革命与建设经典作家", "lidazhao", "李大钊"),
    ("china_classics", "中国革命与建设经典作家", "maozedong", "毛泽东"),
    ("china_classics", "中国革命与建设经典作家", "zhouenlai", "周恩来"),
    ("china_classics", "中国革命与建设经典作家", "liushaoqi", "刘少奇"),
]

# 精选高质量代表作清单（支持直接链接页 & 多章目录页自动展开前若干核心章）
CURATED_URLS: dict[str, list[tuple[str, str]]] = {
    "marx_engels": [
        ("共产党宣言", "https://www.marxists.org/chinese/marx/01.htm"),
        ("德意志意识形态（节选）", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1846.htm"),
        ("论波兰（1847年）", "https://www.marxists.org/chinese/marx/mia-chinese-marx-18471129.htm"),
        ("马克思恩格斯《资本论》书信集（选）", "https://www.marxists.org/chinese/marx-engels/subject/letter-oncapital.htm"),
        ("马克思恩格斯论工会（节选）", "https://www.marxists.org/chinese/marx-engels/subject/onunion.htm"),
    ],
    "marx": [
        ("青年在选择职业时的考虑", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1835-8.htm"),
        ("评普鲁士最近的书报检查令", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-184202.htm"),
        ("马克思致卢格（1843年5月于科隆）", "https://www.marxists.org/chinese/marx/mia-chinese-marx-184305.htm"),
        ("《黑格尔法哲学批判》导言", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1843.htm"),
        ("1844年经济学哲学手稿（选读）", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1844.htm"),
        ("关于费尔巴哈的提纲", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1845.htm"),
        ("关于自由贸易的演说", "https://www.marxists.org/chinese/marx/02.htm"),
        ("雇佣劳动与资本", "https://www.marxists.org/chinese/marx/mia-chinese-marx-184904.htm"),
        ("1848年至1850年的法兰西阶级斗争（目录导读/选）", "https://www.marxists.org/chinese/marx/1850/index.htm"),
        ("路易·波拿巴的雾月十八日（选）", "https://www.marxists.org/chinese/marx/1851-1852/index.htm"),
        ("《政治经济学批判》导言", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1860.htm"),
        ("《政治经济学批判》序言", "https://www.marxists.org/chinese/marx/06.htm"),
        ("国际工人协会成立宣言", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-18640928.htm"),
        ("工资、价格和利润", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1865-5.htm"),
        ("资本和劳动之间的斗争及其结果", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1865.htm"),
        ("资本论第一卷（序言与核心章节选）", "https://www.marxists.org/chinese/marx/capital/index.htm"),
        ("法兰西内战", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1871-4.htm"),
        ("哥达纲领批判", "https://www.marxists.org/chinese/marx/marxist.org-chinese-marx-1875-4.htm"),
    ],
    "engels": [
        ("英国工人阶级状况（选）", "https://www.marxists.org/chinese/engels/1844-1845/index.htm"),
        ("在爱北斐特的演说", "https://www.marxists.org/chinese/engels/mia-chinese-engels-184502.htm"),
        ("共产主义原理", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-1847a.htm"),
        ("《反杜林论》旧序·论辩证法", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-1876a.htm"),
        ("《反杜林论》的准备材料", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-1873a.htm"),
        ("劳动在从猿到人转变过程中的作用", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-1875a.htm"),
        ("《自然辩证法》：导言", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-1875.htm"),
        ("社会主义从空想到科学的发展", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-1880a.htm"),
        ("做一天公平的工作，得一天公平的工资", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-18810501.htm"),
        ("雇佣劳动制度", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-18810515.htm"),
        ("在马克思墓前的讲话", "https://www.marxists.org/chinese/engels/mia-chinese-engels-18830317.htm"),
        ("家庭、私有制和国家的起源（选）", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-1884-3.htm"),
        ("路德维希·费尔巴哈和德国古典哲学的终结", "https://www.marxists.org/chinese/engels/marxist.org-chinese-engels-1888.htm"),
        ("《共产党宣言》一八八八年英文版序言", "https://www.marxists.org/chinese/engels/mia-chinese-engels-18880130.htm"),
    ],
    "lenin": [
        ("弗里德里希·恩格斯", "https://www.marxists.org/chinese/lenin/mia-chinese-lenin-18950907.htm"),
        ("对工厂工人罚款法的解释", "https://www.marxists.org/chinese/lenin/mia-chinese-lenin-1895.htm"),
        ("我们拒绝什么遗产？", "https://www.marxists.org/chinese/lenin/mia-chinese-lenin-189712.htm"),
        ("俄国社会民主主义者的任务", "https://www.marxists.org/chinese/lenin/marxist.org-chinese-lenin-1897.htm"),
        ("谈谈罢工", "https://www.marxists.org/chinese/lenin/marxist.org-chinese-lenin-1899C.htm"),
        ("我们的纲领", "https://www.marxists.org/chinese/lenin/marxist.org-chinese-lenin-1899b.htm"),
        ("《怎么办？》（核心章选）", "https://www.marxists.org/chinese/lenin/1901-1902/index.htm"),
        ("我们纲领中的民族问题", "https://www.marxists.org/chinese/lenin/marxist.org-chinese-lenin-190307.htm"),
        ("社会民主党在民主革命中的两种策略（选）", "https://www.marxists.org/chinese/lenin/190506-07/index.htm"),
        ("马克思主义和修正主义", "https://www.marxists.org/chinese/lenin/09.htm"),
        ("马克思主义的三个来源和三个组成部分", "https://www.marxists.org/chinese/lenin/12.htm"),
        ("马克思主义和改良主义", "https://www.marxists.org/chinese/lenin/13.htm"),
        ("民族问题提纲", "https://www.marxists.org/chinese/lenin/marxist.org-chinese-lenin-191306.htm"),
        ("关于民族问题的批评意见", "https://www.marxists.org/chinese/lenin/marxist.org-chinese-lenin-191310-12.htm"),
        ("卡尔·马克思（节选）", "https://www.marxists.org/chinese/lenin/14.htm"),
        ("帝国主义是资本主义的最高阶段", "https://www.marxists.org/chinese/lenin/15.htm"),
        ("论俄国社会民主工党在俄国革命中的任务", "https://www.marxists.org/chinese/lenin/mia-chinese-lenin-19170316.htm"),
        ("四月提纲报告", "https://www.marxists.org/chinese/lenin/mia-chinese-lenin-19170404.htm"),
        ("国家与革命（全部核心章）", "https://www.marxists.org/chinese/lenin/191708-09/index.htm"),
        ("布尔什维克能保持国家政权吗？", "https://www.marxists.org/chinese/lenin/mia-chinese-lenin-19171001.htm"),
        ("苏维埃政权的当前任务", "https://www.marxists.org/chinese/lenin/mia-chinese-lenin-191804.htm"),
        ("共产主义运动中的“左派”幼稚病（选）", "https://www.marxists.org/chinese/lenin/192004/index.htm"),
        ("论战斗唯物主义的意义", "https://www.marxists.org/chinese/lenin/23.htm"),
        ("宁肯少些，但要好些", "https://www.marxists.org/chinese/lenin/mia-chinese-lenin-19230304.htm"),
    ],
    "stalin": [
        ("社会民主党怎样理解民族问题？", "https://www.marxists.org/chinese/stalin/mia-chinese-stalin-19040901.htm"),
        ("马克思主义和民族问题", "https://www.marxists.org/chinese/stalin/marxist.org-chinese-stalin-1912.htm"),
        ("论列宁", "https://www.marxists.org/chinese/stalin/mia-chinese-stalin-19240212.htm"),
        ("论列宁主义基础", "https://www.marxists.org/chinese/stalin/mia-chinese-stalin-192404.htm"),
        ("纪念《共产党宣言》发表100周年的讲话", "https://www.marxists.org/chinese/stalin/mia-chinese-stalin-19480314.htm"),
        ("马克思主义与语言学问题", "https://www.marxists.org/chinese/stalin/mia-chinese-stalin-1950.htm"),
    ],
    "plekhanov": [
        ("个人在历史上的作用问题", "https://www.marxists.org/chinese/plekhanov/marxist.org-chinese-Plekhanov-1898.htm"),
    ],
    "luxemburg": [
        ("社会改良还是革命？（选）", "https://www.marxists.org/chinese/rosa-luxemburg/1898/index.htm"),
        ("俄国革命（1905年）", "https://www.marxists.org/chinese/rosa-luxemburg/Rosa_190501.htm"),
        ("群众罢工、党和工会", "https://www.marxists.org/chinese/rosa-luxemburg/marxist.org-chinese-rosa-1906.htm"),
        ("民族问题与自治（摘录）", "https://www.marxists.org/chinese/rosa-luxemburg/Rosa_190806.htm"),
        ("论俄国革命", "https://www.marxists.org/chinese/rosa-luxemburg/marxist.org-chinese-rosa-1918.htm"),
    ],
    "gramsci": [
        ("我讨厌新年", "https://www.marxists.org/chinese/gramsci/mia-chinese-gramsci-19160101.htm"),
        ("反对《资本论》的革命", "https://www.marxists.org/chinese/gramsci/01.htm"),
        ("马克思主义问题（《狱中札记》选）", "https://www.marxists.org/chinese/gramsci/marxist/index.htm"),
    ],
}

# 动态补充清单：从作者索引 HTML 中精选高质量本人原著（严格过滤批判汇编与传记）
AUTO_PICK_LIMITS = {
    "stalin": 16,
    "plekhanov": 12,
    "luxemburg": 10,
    "gramsci": 10,
    "lidazhao": 24,
    "zhouenlai": 28,
    "liushaoqi": 20,
}

INDEX_BASES = {
    "stalin": "https://www.marxists.org/chinese/stalin/index.htm",
    "plekhanov": "https://www.marxists.org/chinese/plekhanov/index.htm",
    "luxemburg": "https://www.marxists.org/chinese/rosa-luxemburg/index.htm",
    "gramsci": "https://www.marxists.org/chinese/gramsci/index.htm",
    "lidazhao": "https://www.marxists.org/chinese/lidazhao/index.htm",
    "zhouenlai": "https://www.marxists.org/chinese/zhouenlai/index.htm",
    "liushaoqi": "https://www.marxists.org/chinese/liushaoqi/index.htm",
}

AUTHOR_DISPLAY = {gid: gname for _sk, _sn, gid, gname in AUTHOR_GROUPS}


def decode_bytes(raw: bytes) -> str:
    low = raw[:1200].lower()
    if b"utf-8" in low or b"utf8" in low:
        return raw.decode("utf-8", errors="ignore")
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("gb18030", errors="ignore")


def fetch_url(url: str) -> str:
    PAGE_CACHE.mkdir(parents=True, exist_ok=True)
    h = hashlib.md5(url.encode("utf-8")).hexdigest()
    cp = PAGE_CACHE / f"{h}.html"
    if cp.is_file() and cp.stat().st_size > 100:
        return decode_bytes(cp.read_bytes())
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; StudyHubArchive/1.0)",
            "Accept-Language": "zh-CN,zh;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=14) as r:
            raw = r.read()
        cp.write_bytes(raw)
        return decode_bytes(raw)
    except Exception:
        return ""


def strip_marxists_html(page_html: str) -> tuple[str, list[list[str]], str]:
    """提取 marxists.org/chinese 页面正文、原著注释、来源说明。"""
    if not page_html:
        return "", [], ""
    # 去 script/style/comment/head
    s = re.sub(r"<!--.*?-->", "", page_html, flags=re.S)
    s = re.sub(r"<(script|style|head|title)[^>]*>.*?</\1>", "", s, flags=re.S | re.I)
    # 尝试截取 body
    mb = re.search(r"<body[^>]*>(.*)</body>", s, flags=re.S | re.I)
    if mb:
        s = mb.group(1)
    # 去掉常见页首/页尾导航表
    s = re.sub(r"<table[^>]*class=[\"']?(?:header|footer|nav)[\"']?[^>]*>.*?</table>", "", s, flags=re.S | re.I)
    # 换行转换
    s = re.sub(r"</?(?:p|div|br|h[1-6]|li|tr|blockquote|hr)[^>]*>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    s = s.replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ").replace("\u3000", "  ").replace("\ufffd", "")

    lines = []
    skip_tail_markers = ("中文马克思主义文库", "返回文库首页", "回到页首", "回目录", "版权所有", "感谢网友", "转载请", "Last updated", "Transcribed by")
    for raw_ln in s.split("\n"):
        ln = re.sub(r"[ \t]{2,}", " ", raw_ln).strip()
        if not ln:
            if lines and lines[-1] != "":
                lines.append("")
            continue
        if ln.startswith("中文马克思主义文库") or (len(lines) < 3 and "->" in ln):
            continue
        if len(ln) <= 35 and any(m in ln for m in skip_tail_markers):
            continue
        if re.match(r"^(?:上一[篇节章]|下一[篇节章]|目录|返回|首页|上页|下页|\[\s*目录\s*\]|<<<|>>>|\|)", ln):
            continue
        if ln in ("马克思", "恩格斯", "列宁", "斯大林", "毛泽东", "周恩来", "刘少奇", "李大钊", "普列汉诺夫", "卢森堡", "葛兰西"):
            continue
        lines.append(ln)

    while lines and not lines[0]:
        lines.pop(0)
    while lines and not lines[-1]:
        lines.pop()

    # 剥离文末“注释”/“注”块
    full_text = "\n".join(lines)
    glosses: list[list[str]] = []
    m_note = re.search(r"\n\s*(?:注\s*释|原\s*注|校\s*注|注)\s*\n", full_text)
    if m_note and m_note.start() > len(full_text) * 0.4:
        note_block = full_text[m_note.end() :].strip()
        full_text = full_text[: m_note.start()].strip()
        for nln in note_block.split("\n"):
            nln = nln.strip()
            if not nln:
                continue
            mn = re.match(r"^[\[〔(（]?(\d{1,3})[\]〕)）\.、]\s*(.+)$", nln)
            if mn:
                glosses.append([f"注 [{mn.group(1)}]", mn.group(2).strip()[:320]])
            elif glosses:
                glosses[-1][1] = (glosses[-1][1] + " " + nln).strip()[:360]
            if len(glosses) >= 40:
                break

    # 整理段落
    full_text = re.sub(r"\n{3,}", "\n\n", full_text).strip()
    source_note = ""
    if len(full_text) > MAX_TEXT_CHARS:
        cut = full_text.rfind("\n", 0, MAX_TEXT_CHARS)
        if cut < MAX_TEXT_CHARS // 2:
            cut = MAX_TEXT_CHARS
        full_text = full_text[:cut].strip() + "\n\n……（本文篇幅宏大，此处收录前部核心章节，完整全文可查阅来源链接。）"
        source_note = "（篇幅超长，已按自然段截取前部核心内容）"
    return full_text, glosses, source_note


def extract_subchapters_from_index(index_url: str, max_chapters: int = 6) -> list[tuple[str, str]]:
    h = fetch_url(index_url)
    if not h:
        return []
    links = []
    seen = set()
    for href, label in re.findall(r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', h, re.S | re.I):
        t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", label))).strip()
        if not t or href.startswith("#") or href.endswith((".pdf", ".chm", ".zip", ".jpg", ".png")):
            continue
        if "index.htm" in href.lower() or href.startswith("../"):
            continue
        if ".htm" not in href.lower():
            continue
        full = urljoin(index_url, href)
        if full in seen or len(t) < 2:
            continue
        seen.add(full)
        links.append((t, full))
        if len(links) >= max_chapters:
            break
    return links


def classify_theme(title: str, body: str) -> str:
    txt = title + "\n" + body[:400]
    if any(k in txt for k in ("哲学", "唯物", "辩证", "矛盾", "实践论", "费尔巴哈", "自然辩证法", "认识", "意识形态", "方法论", "文化", "语言学", "个人在历史", "战斗唯物")):
        return "哲学与方法论"
    if any(k in txt for k in ("资本", "政治经济学", "工资", "雇佣劳动", "商品", "剩余价值", "自由贸易", "帝国主义", "经济政策", "经济工作", "粮食税", "合作社", "工业化", "苏联社会主义经济", "财政", "经济")):
        return "政治经济学"
    if any(k in txt for k in ("共产党宣言", "共产主义原理", "空想到科学", "国家与革命", "家庭、私有制", "哥达纲领", "党", "修养", "整风", "纲领", "社会主义", "列宁主义基础", "青年团", "幼稚病", "修正主义", "改良主义", "两个务必", "联合政府", "民主专政", "人民内部矛盾", "十大关系", "统一战线", "知识分子")):
        return "科学社会主义与党建"
    return "革命战略与实践"


def load_works_js() -> dict[str, dict]:
    if not WORKS_JS.is_file():
        return {}
    out = subprocess.check_output(
        [
            "node",
            "-e",
            f"const fs=require('fs');const window={{}};eval(fs.readFileSync({json.dumps(str(WORKS_JS))},'utf8'));console.log(JSON.stringify(window.__WORKS_DATA__.works||[]));",
        ],
        text=True,
    )
    works = json.loads(out)
    res = {}
    for w in works:
        norm = re.sub(r"[\s《》〈〉·，。？！“”\"'()（）]", "", str(w.get("title") or ""))
        if norm:
            res[norm] = w
    return res


def load_mao_selected(guides: dict[str, dict]) -> list[dict]:
    """仅读取人民出版社官方《毛泽东选集》第一至第五卷（001..005），严格跳过 006、007。"""
    records = []
    md_files = sorted(MAO_DIR.rglob("*.md"))
    for p in md_files:
        rel = str(p.relative_to(MAO_DIR))
        if not re.match(r"^00[1-5]-", rel):
            continue
        if p.name.lower() == "readme.md" or "目录" in p.name:
            continue
        raw = p.read_text(encoding="utf-8", errors="ignore").replace("\r\n", "\n").replace("\ufffd", "")
        raw = re.sub(r"^#+\s*", "", raw, count=1).strip()
        if len(raw) < 60:
            continue

        # 标题清洗：去掉文件名前缀如 001-
        stem = re.sub(r"^\d+[-_、.\s]*", "", p.stem).strip()
        vol_match = re.match(r"^00([1-5])-([^\s/]+)", rel)
        vol_label = f"《毛泽东选集》第{'一二三四五'[int(vol_match.group(1))-1]}卷" if vol_match else "《毛泽东选集》"

        # 清理文末冗余链接/注释并提取脚注
        glosses: list[list[str]] = []
        m_note = re.search(r"\n\s*(?:#+\s*)?(?:注\s*释|原\s*注)\s*\n", raw)
        body = raw
        if m_note and m_note.start() > len(raw) * 0.35:
            nb = raw[m_note.end() :].strip()
            body = raw[: m_note.start()].strip()
            for nln in nb.split("\n"):
                nln = nln.strip()
                mn = re.match(r"^[\[〔(（\*]*(\d{1,3})[\]〕)）\.、\*]*\s*(.+)$", nln)
                if mn:
                    glosses.append([f"注 [{mn.group(1)}]", mn.group(2).strip()[:320]])
                elif glosses and nln:
                    glosses[-1][1] = (glosses[-1][1] + " " + nln).strip()[:360]
                if len(glosses) >= 40:
                    break

        # 去除 markdown 图片、标题井号、引用符号、分隔星号与粗体残留
        body = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", body)
        body = re.sub(r"^#{1,6}\s+", "", body, flags=re.M)
        body = re.sub(r"(?m)^>\s*", "", body)
        body = re.sub(r"(?m)^\*{3,}\s*$", "", body)
        body = re.sub(r"\*\*(.+?)\*\*", r"\1", body)
        body = re.sub(r"\n{3,}", "\n\n", body).strip()

        # 匹配 worksData.js 导读要点
        norm_title = re.sub(r"[\s《》〈〉·，。？！“”\"'()（）]", "", stem)
        guide = guides.get(norm_title)
        tr = ""
        bg_parts = [f"收入版本：{vol_label}（人民出版社版）"]
        if guide:
            date_lbl = guide.get("dateLabel") or ""
            if date_lbl:
                bg_parts.insert(0, f"写作时间：{date_lbl}")
            if guide.get("summary"):
                tr = f"【内容提要】\n{guide['summary']}"
            if guide.get("points"):
                pts = "\n".join(f"• {pt}" for pt in guide["points"])
                tr = (tr + "\n\n【核心论点】\n" + pts).strip()
            if guide.get("editionNote"):
                bg_parts.append(f"版本说明：{guide['editionNote']}")
            if not glosses and guide.get("notes"):
                for nt in guide["notes"][:30]:
                    if isinstance(nt, dict):
                        glosses.append([str(nt.get("id") or "注释"), str(nt.get("text") or "")[:320]])
                    elif isinstance(nt, str):
                        glosses.append(["注释", nt[:320]])

        if len(body) > MAX_TEXT_CHARS:
            cut = body.rfind("\n", 0, MAX_TEXT_CHARS)
            body = body[: cut if cut > MAX_TEXT_CHARS // 2 else MAX_TEXT_CHARS].strip() + "\n\n……（本文篇幅较长，此处收录核心前部章节。）"

        records.append({
            "title": stem,
            "author": "毛泽东",
            "cat": classify_theme(stem, body),
            "t": body,
            "tr": tr,
            "g": glosses,
            "bg": "\n".join(bg_parts),
        })
    return records


def pick_extra_from_index(gid: str, existing_urls: set[str]) -> list[tuple[str, str]]:
    limit = AUTO_PICK_LIMITS.get(gid, 0)
    idx_file = IDX_CACHE / f"{gid}.html"
    if not limit or not idx_file.is_file():
        return []
    raw = idx_file.read_bytes()
    txt = decode_bytes(raw)
    base = INDEX_BASES[gid]
    picked = []
    banned = ("1967/", "memory/", "review/", "clara-zetkin/", "letter/", "pdf/", "abc/", "捷依奇", "魏尔", "奈特尔", "弗莱希特海姆", "布蒂吉格", "导论（", "前言（", "编年史", "注释", "目录", "传记", "评论", "批判资料", "反革命修正主义", "李立三", "托洛茨基", "书信集")
    for href, label in re.findall(r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', txt, re.S | re.I):
        t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", label))).strip()
        if not t or len(t) < 3 or len(t) > 36:
            continue
        if ".htm" not in href.lower() or "index.htm" in href.lower() or href.startswith("../"):
            continue
        full = urljoin(base, href)
        if full in existing_urls or any(b in full or b in t for b in banned):
            continue
        if any(x[0] == t for x in picked):
            continue
        existing_urls.add(full)
        picked.append((t, full))
        if len(picked) >= limit:
            break
    return picked


def fetch_task(task: tuple[str, str, str]) -> dict | None:
    gid, title, url = task
    page_html = fetch_url(url)
    if not page_html:
        return None
    body, glosses, snote = strip_marxists_html(page_html)
    if len(body) < 120:
        return None
    bg = f"文献来源：中文马克思主义文库\n原始链接：{url}"
    if snote:
        bg += f"\n{snote}"
    return {
        "gid": gid,
        "title": title,
        "author": AUTHOR_DISPLAY[gid],
        "cat": classify_theme(title, body),
        "t": body,
        "tr": "",
        "g": glosses,
        "bg": bg,
    }


def main() -> None:
    print("Step 1: Loading Mao Selected Works (vols 1-5 only) + worksData.js guides...")
    guides = load_works_js()
    mao_records = load_mao_selected(guides)
    print(f"  Mao records (vols 1-5): {len(mao_records)}")

    print("Step 2: Expanding curated & author-index URLs from marxists.org/chinese/...")
    tasks: list[tuple[str, str, str]] = []
    seen_urls: set[str] = set()

    for gid, items in CURATED_URLS.items():
        for title, url in items:
            if url.endswith("/index.htm"):
                max_ch = 7 if ("191708-09" in url or "capital" in url) else 5
                subs = extract_subchapters_from_index(url, max_chapters=max_ch)
                if subs:
                    base_short = title.split("（")[0]
                    for sub_t, sub_u in subs:
                        if sub_u in seen_urls:
                            continue
                        seen_urls.add(sub_u)
                        disp = sub_t if base_short in sub_t else f"{base_short}·{sub_t}"
                        tasks.append((gid, disp[:48], sub_u))
                continue
            if url in seen_urls:
                continue
            seen_urls.add(url)
            tasks.append((gid, title, url))

    for gid in AUTO_PICK_LIMITS:
        extras = pick_extra_from_index(gid, seen_urls)
        for title, url in extras:
            tasks.append((gid, title, url))

    print(f"  Total pages to fetch (with local cache): {len(tasks)}")

    grouped: dict[str, list[dict]] = defaultdict(list)
    grouped["maozedong"] = mao_records

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        results = list(ex.map(fetch_task, tasks))

    ok_cnt = 0
    for r in results:
        if r is None:
            continue
        gid = r.pop("gid")
        grouped[gid].append(r)
        ok_cnt += 1
    print(f"  Successfully extracted {ok_cnt}/{len(tasks)} non-Mao classic documents.")

    # 按作者去重标题 & 写分片
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for old_f in DATA_DIR.glob("*.json"):
        old_f.unlink()

    curriculum = []
    lesson_map = {}
    meta_map = {}
    wid_counter = 1
    total_count = 0

    cat_order = ("哲学与方法论", "政治经济学", "科学社会主义与党建", "革命战略与实践")

    for _sk, stage_name, gid, gname in AUTHOR_GROUPS:
        raw_items = grouped.get(gid, [])
        seen_t = set()
        deduped = []
        for it in raw_items:
            tk = re.sub(r"\s+", "", it["title"])
            if tk in seen_t:
                continue
            seen_t.add(tk)
            deduped.append(it)
        if not deduped:
            continue

        by_cat: dict[str, list[dict]] = defaultdict(list)
        for it in deduped:
            by_cat[it["cat"]].append(it)

        categories = []
        chunk_obj = {}
        for cat in cat_order:
            c_items = by_cat.get(cat, [])
            if not c_items:
                continue
            titles = []
            for idx_in_cat, it in enumerate(c_items):
                wid = f"pl{wid_counter:04d}"
                wid_counter += 1
                uid = f"{gid}_{cat}_{idx_in_cat}"
                titles.append(it["title"])
                lesson_map[uid] = wid
                meta_map[wid] = [it["author"], 1]
                chunk_obj[wid] = {
                    "a": it["author"],
                    "t": it["t"],
                    "tr": it["tr"],
                    "g": it["g"],
                    "bg": it["bg"],
                }
                total_count += 1
            categories.append({"type": cat, "label": cat, "items": titles})

        shard_path = DATA_DIR / f"{gid}.json"
        shard_path.write_text(json.dumps(chunk_obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        curriculum.append({
            "id": gid,
            "stage": stage_name,
            "grade": gname,
            "categories": categories,
        })

    (DATA_DIR / "index.json").write_text(
        json.dumps(
            {
                "curriculum": curriculum,
                "coastal": [],
                "lessonMap": lesson_map,
                "meta": meta_map,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )

    sizes = sorted(((p.stat().st_size, p.name) for p in DATA_DIR.glob("*.json")), reverse=True)
    total_mb = sum(s for s, _ in sizes) / (1024 * 1024)
    print(f"Wrote {len(curriculum)} authors, {total_count} works, total raw JSON = {total_mb:.2f} MB")
    for s, name in sizes:
        print(f"  {s / 1024 / 1024:.2f} MB  {name}")

    today = datetime.now().strftime("%Y-%m-%d")
    pack_meta = {
        "title": "无产阶级文库",
        "category": "历史与政治",
        "tags": ["马克思主义", "经典原著", "毛泽东选集", "政治经济学", "哲学"],
        "summary": f"按人物编目收录马克思、恩格斯、列宁、斯大林、普列汉诺夫、卢森堡、葛兰西、李大钊、毛泽东（选集一至五卷官方版）、周恩来、刘少奇等 {len(curriculum)} 位经典作家共 {total_count} 篇文献与导读注释。",
        "type": "app",
        "engine": "corpus",
        "dataBase": "./data",
        "corpus": {
            "format": "curriculum-sharded",
            "autoPreload": False,
            "wrapTitleBookMarks": True,
            "allGroupsLabel": "全部经典作家",
            "unitLabel": "篇",
            "searchPlaceholder": "搜索篇名、作者、正文或注释…",
            "authorFallback": "经典文献",
            "categories": [
                ["ALL", "全部主题"],
                ["哲学与方法论", "哲学与方法论"],
                ["政治经济学", "政治经济学"],
                ["科学社会主义与党建", "科学社会主义与党建"],
                ["革命战略与实践", "革命战略与实践"],
            ],
            "classicalCategories": [],
            "centerPoetryCategories": [],
            "sections": {
                "paneTitle": "导读要点、注释与出处",
                "translation": "核心要点与导读",
                "gloss": "文献注释与词条",
                "glossModern": "文献注释与词条",
                "background": "写作背景与版本出处",
                "empty": "本篇为经典原著全文，可在右侧记录阅读感悟。",
            },
        },
        "stats": f"{total_count} 篇",
        "updated": today,
        "pinned": True,
        "order": 4,
    }
    (OUT_DIR / "meta.json").write_text(json.dumps(pack_meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_DIR / 'meta.json'}")


if __name__ == "__main__":
    main()
