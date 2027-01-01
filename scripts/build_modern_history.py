#!/usr/bin/env python3
"""构建《中国近现代史纲要（1840—今）》权威语料知识包：lib/modern-chinese-history/data/。

严格依据中央马克思主义理论研究和建设工程重点教材《中国近现代史纲要》（2023年版）、
中共中央党史和文献研究院《中国共产党一百年大事记》《中华人民共和国大事记》、
《中国共产党简史》、党的三个历史决议（1945/1981/2021）、党的二十大报告及
二十届三中、四中、五中全会权威文献编纂，坚持唯物史观与正确党史观。

数据源（预先下载至 /tmp/study_hub_etl/history/）：
- modern_history_late_qing.py：1840—1919 晚清与辛亥权威长篇专题及精选新时期专题
- politics.md：2023年版《中国近现代史纲要》十章综述与要点（全量解析，无截断）
- spark_events.json：《中国共产党简史》+ 星火日历（551条结构化事件，跳过 ocrDesc 噪声）
- ccp_100y.html：《中国共产党一百年大事记（1921年7月－2021年6月）》（全文分卷）
- prc_70y.html：《中华人民共和国大事记（1949年10月－2019年9月）》（全文分卷）
- res_1945.html / res_1981.html / res_2021.html：党的三个历史决议全文
- xinhai110.html：纪念辛亥革命110周年大会讲话全文
- cpc20.html / plenum20_3.html / plenum20_4.html / plenum20_5.html：新时代核心文献全文
"""

from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from modern_history_late_qing import CURATED_SPECIAL, LATE_QING_TOPICS

ROOT = SCRIPT_DIR.parent
OUT_DIR = ROOT / "lib" / "modern-chinese-history"
DATA_DIR = OUT_DIR / "data"
ETL_DIR = Path("/tmp/study_hub_etl/history")
POLITICS_MD = ETL_DIR / "politics.md"
SPARK_JSON = ETL_DIR / "spark_events.json"

CHAPTERS = [
    ("part1", "第一编 · 晚清变局与旧民主主义革命（1840—1919）", "ch01", "第一章 磨难与抗争"),
    ("part1", "第一编 · 晚清变局与旧民主主义革命（1840—1919）", "ch02", "第二章 早期探索"),
    ("part1", "第一编 · 晚清变局与旧民主主义革命（1840—1919）", "ch03", "第三章 辛亥革命"),
    ("part2", "第二编 · 新民主主义革命时期（1919—1949）", "ch04", "第四章 开天辟地"),
    ("part2", "第二编 · 新民主主义革命时期（1919—1949）", "ch05", "第五章 革命新道路"),
    ("part2", "第二编 · 新民主主义革命时期（1919—1949）", "ch06", "第六章 抗日战争"),
    ("part2", "第二编 · 新民主主义革命时期（1919—1949）", "ch07", "第七章 建立新中国"),
    ("part3", "第三编 · 社会主义革命、建设与改革开放（1949—今）", "ch08", "第八章 建国与探索"),
    ("part3", "第三编 · 社会主义革命、建设与改革开放（1949—今）", "ch09", "第九章 改革开放"),
    ("part3", "第三编 · 社会主义革命、建设与改革开放（1949—今）", "ch10", "第十章 新时代征程"),
]

CHAPTER_FULL_NAMES = {
    "ch01": "进入近代后中华民族的磨难与抗争（1840—1919）",
    "ch02": "不同社会力量对国家出路的早期探索（1851—1898）",
    "ch03": "辛亥革命与君主专制制度的终结（1894—1919）",
    "ch04": "中国共产党成立和中国革命新局面（1919—1927）",
    "ch05": "中国革命的新道路（1927—1936）",
    "ch06": "中华民族的抗日战争（1931—1945）",
    "ch07": "为建立新中国而奋斗（1945—1949）",
    "ch08": "中华人民共和国的成立与中国社会主义建设道路的探索（1949—1976）",
    "ch09": "改革开放与中国特色社会主义的开创和发展（1978—2012）",
    "ch10": "中国特色社会主义进入新时代（2012—2026）",
}

CHAPTER_MATCH_KEY = {
    "ch01": "第一章 进入近代后中华民族的磨难与抗争",
    "ch02": "第二章 不同社会力量对国家出路的早期探索",
    "ch03": "第三章 辛亥革命与君主专制制度的终结",
    "ch04": "第四章 中国共产党成立和中国革命新局面",
    "ch05": "第五章 中国革命的新道路",
    "ch06": "第六章 中华民族的抗日战争",
    "ch07": "第七章 为建立新中国而奋斗",
    "ch08": "第八章 中华人民共和国的成立与中国社会主义建设道路的探索",
    "ch09": "第九章 改革开放",
    "ch10": "第十章 中国特色社会主义进入新时代",
}

CN_DIGITS = {"〇": 0, "零": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}


class _BodyParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.skip = 0
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag in ("script", "style", "noscript", "svg", "iframe"):
            self.skip += 1
        if tag in ("p", "br", "div", "h1", "h2", "h3", "h4", "li", "tr"):
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "noscript", "svg", "iframe") and self.skip > 0:
            self.skip -= 1
        if tag in ("p", "div", "h1", "h2", "h3", "h4", "li", "tr"):
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.skip:
            self.parts.append(data)


def load_html_lines(filename: str) -> list[str]:
    raw = (ETL_DIR / filename).read_bytes()
    txt = ""
    try:
        txt = raw.decode("utf-8")
    except UnicodeDecodeError:
        txt = raw.decode("gb18030", errors="ignore")
    if not any(k in txt for k in ("中国共产党", "决议", "大事记", "全会", "辛亥革命")):
        txt = raw.decode("gb18030", errors="ignore")
    parser = _BodyParser()
    parser.feed(txt)
    s = re.sub(r"\u3000+", "", "".join(parser.parts))
    s = re.sub(r"\xa0+", " ", s)
    lines = [re.sub(r"[ \t\r]+", " ", ln).strip() for ln in s.splitlines()]
    return [ln for ln in lines if ln]


def extract_slice(filename: str, start_marker: str, end_markers: tuple[str, ...]) -> list[str]:
    lines = load_html_lines(filename)
    si = next((i for i, ln in enumerate(lines) if start_marker in ln), 0)
    out = []
    for ln in lines[si:]:
        if end_markers and any(em in ln for em in end_markers):
            break
        if ln in ("分享", "打印", "纠错", "返回", "复制链接"):
            break
        out.append(ln)
    return [ln for ln in out if ln]


def clean_plain(text: str) -> str:
    s = str(text or "").strip()
    s = re.sub(r"《<([^>]+)>", r"《〈\1〉", s)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</?(?:u|b|i|strong|em|span|font|sup|sub|p|div)[^>]*>", "", s, flags=re.I)
    s = s.replace("==", "").replace("\ufffd", "")
    # 去除备考/口语括号
    s = re.sub(
        r"[（(][^（）()]*(?:不要套到|有点激进|注意区分|注意[：:]|高频考点|易错|必背|考题|选择题|陷阱|背诵|记住|考研)[^（）()]*[）)]",
        "",
        s,
    )
    s = s.replace("召開", "召开").replace("爆發", "爆发").replace("領導", "领导").replace("革命軍", "革命军")
    cleaned_lines = []
    for raw_ln in s.split("\n"):
        ln = raw_ln.strip()
        if not ln:
            if cleaned_lines and cleaned_lines[-1] != "":
                cleaned_lines.append("")
            continue
        if re.match(r"^\|?[\s:\-|]+\|?$", ln) and ("-" in ln or "|" in ln):
            continue
        if "|" in ln:
            cells = [c.strip() for c in ln.strip("|").split("|") if c.strip()]
            ln = "：".join(cells) if len(cells) == 2 else "；".join(cells)
        ln = re.sub(r"^(?:[\*\-•]\s+|\d{1,3}[a-zA-Z]\.\s*)", "", ln).strip()
        if ln:
            cleaned_lines.append(ln)
    s = "\n".join(cleaned_lines)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def cn_year_to_int(s: str) -> int | None:
    m = re.match(r"^([一二][九零〇一二][〇一二三四五六七八九零]{2})年$", s.strip())
    if not m:
        return None
    val = 0
    for ch in m.group(1):
        d = CN_DIGITS.get(ch)
        if d is None:
            return None
        val = val * 10 + d
    return val


def parse_chronicle_years(filename: str, is_cn_year: bool) -> dict[int, list[str]]:
    lines = load_html_lines(filename)
    by_year: dict[int, list[str]] = defaultdict(list)
    cur_year: int | None = None
    for ln in lines:
        if any(stop in ln for stop in ("发布时间：", "相关阅读推荐", "分享到 ：", "版权所有")):
            continue
        if is_cn_year:
            yr = cn_year_to_int(ln)
        else:
            m = re.match(r"^(19[2-9]\d|20[0-2]\d)年$", ln)
            yr = int(m.group(1)) if m else None
        if yr is not None:
            cur_year = yr
            continue
        if cur_year is not None:
            # 过滤导航垃圾行
            if ln.startswith(("作者：", "来源：", "中共中央党史和文献研究院>>")):
                continue
            by_year[cur_year].append(ln)
    return by_year


def parse_politics_chapters() -> dict[str, list[str]]:
    md = POLITICS_MD.read_text(encoding="utf-8")
    start = md.index("## 中国近现代史纲要")
    end = md.find("### 绪论 当担复兴大任", start)
    part = md[start:end] if end > start else md[start:]

    sections: dict[str, list[str]] = defaultdict(list)
    cur_ch = None
    for line in part.splitlines():
        line = line.strip()
        if line.startswith("### "):
            matched = None
            for cid, key in CHAPTER_MATCH_KEY.items():
                if key in line:
                    matched = cid
                    break
            cur_ch = matched
            continue
        if not cur_ch or not line or line in ("---", "***"):
            continue
        sections[cur_ch].append(line)
    return sections


def extract_doc_headings(lines: list[str], limit: int = 8) -> list[list[str]]:
    """从官方长文献提取章节标题及首句摘要作为右侧伴读卡片（绝不重复占位文字）。"""
    headings: list[list[str]] = []
    seen_k: set[str] = set()
    seen_v: set[str] = set()
    for i, ln in enumerate(lines):
        if len(ln) > 48:
            continue
        if re.match(r"^(?:[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）|\d+\.|（\d+）)", ln):
            k = ln[:28].strip()
            if k in seen_k or len(k) < 3:
                continue
            # 取标题之后第一段非标题正文作为独特摘要
            preview = ""
            for nxt in lines[i + 1 : i + 4]:
                cn = clean_plain(nxt)
                if len(cn) >= 16:
                    preview = cn[:90] + ("…" if len(cn) > 90 else "")
                    break
            if not preview or preview in seen_v:
                continue
            seen_k.add(k)
            seen_v.add(preview)
            headings.append([k, preview])
            if len(headings) >= limit:
                break
    return headings


def build_official_documents() -> list[dict]:
    """构建权威原始文献条目（党的三个历史决议、二十大报告、三中/四中/五中全会、辛亥110周年讲话）。"""
    specs = [
        {
            "ch": "ch03",
            "sortYear": 1911.9,
            "date": "2021年10月9日",
            "title": "文献：《在纪念辛亥革命110周年大会上的讲话》",
            "source": "习近平 · 中华人民共和国外交部/新华社",
            "file": "xinhai110.html",
            "start": "同志们，朋友们：",
            "end": ("相关链接", "外交部"),
            "tr": "这篇重要讲话全面回顾了辛亥革命110年来的历史启示，高度评价了孙中山先生等革命先驱的伟大历史功绩，深刻阐明中国共产党人是孙中山先生革命事业最坚定的支持者、最忠诚的合作者、最忠实的继承者。",
            "bg": "刊载于中华人民共和国外交部官网权威发布文本，作为理解辛亥革命历史地位、历史启示与中华民族伟大复兴主题的核心当代文献。",
            "meta_g": [
                ["发表时间", "2021年10月9日"],
                ["发表场合", "纪念辛亥革命110周年大会"],
                ["核心论断", "辛亥革命永远是中华民族伟大复兴征程上一座巍然屹立的里程碑。"],
                ["五项历史启示", "坚持中国共产党领导、坚持中国特色社会主义道路、依靠人民、高举爱国主义旗帜、坚持独立自主与和平发展。"],
            ],
        },
        {
            "ch": "ch06",
            "sortYear": 1945.4,
            "date": "1945年4月20日",
            "title": "文献：《关于若干历史问题的决议》（第一个历史决议）",
            "source": "中共六届七中全会通过 · 共产党员网/人民网",
            "file": "res_1945.html",
            "start": "（一九四五年四月二十日中国共产党第六届",
            "end": ("发布时间：",),
            "tr": "党的第一个历史决议系统总结了建党以来特别是土地革命战争时期党内“左”右倾错误的深刻教训，确立了毛泽东同志在党中央和全党的领导地位，使全党在马克思列宁主义、毛泽东思想基础上达到空前团结，为党的七大胜利召开和抗战、解放战争胜利奠定了坚实基础。",
            "bg": "1945年4月20日中国共产党第六届中央委员会扩大的第七次全体会议原则通过，收录自共产党员网权威全文。",
            "meta_g": [
                ["通过时间", "1945年4月20日"],
                ["通过会议", "中共六届七中全会"],
                ["历史地位", "中国共产党历史上第一个历史决议，标志着延安整风运动圆满收官。"],
                ["关键方针", "惩前毖后，治病救人；既要弄清思想，又要团结同志。"],
            ],
        },
        {
            "ch": "ch09",
            "sortYear": 1981.6,
            "date": "1981年6月27日",
            "title": "文献：《关于建国以来党的若干历史问题的决议》（第二个历史决议）",
            "source": "中共十一届六中全会通过 · 共产党员网/中国政府网",
            "file": "res_1981.html",
            "start": "（一九八一年六月二十七日中国共产党第十一届",
            "end": ("发布时间：",),
            "tr": "党的第二个历史决议实事求是地评价了新中国成立32年来的历史功过，科学确立了毛泽东同志的历史地位和毛泽东思想的指导地位，彻底否定“文化大革命”，标志着党在指导思想上的拨乱反正胜利完成。",
            "bg": "1981年6月27日中国共产党第十一届中央委员会第六次全体会议一致通过，收录自共产党员网权威全文。",
            "meta_g": [
                ["通过时间", "1981年6月27日"],
                ["通过会议", "中共十一届六中全会"],
                ["历史地位", "中国共产党历史上第二个历史决议，统一了全党思想，保障了改革开放顺利前行。"],
                ["核心结论", "毛泽东同志功绩是第一位的，错误是第二位的；毛泽东思想是中国共产党集体智慧的结晶。"],
            ],
        },
        {
            "ch": "ch10",
            "sortYear": 2021.11,
            "date": "2021年11月11日",
            "title": "文献：《中共中央关于党的百年奋斗重大成就和历史经验的决议》（第三个历史决议）",
            "source": "中共十九届六中全会通过 · 新华社/中国政府网",
            "file": "res_2021.html",
            "start": "（2021年11月11日中国共产党第十九届",
            "end": ("相关阅读推荐", "生态环境部", "ICP备案"),
            "tr": "党的第三个历史决议全面总结了中国共产党百年奋斗的重大成就和“十个坚持”历史经验，深刻阐述“两个确立”的决定性意义与“十个明确”的理论内涵，是新时代中国共产党人牢记初心使命、坚持和发展中国特色社会主义的政治宣言。",
            "bg": "2021年11月11日中国共产党第十九届中央委员会第六次全体会议通过，收录自生态环境部官网转载新华社权威全文。",
            "meta_g": [
                ["通过时间", "2021年11月11日"],
                ["通过会议", "中共十九届六中全会"],
                ["历史地位", "中国共产党历史上第三个历史决议，是一篇光辉的马克思主义纲领性文献。"],
                ["十个坚持", "坚持党的领导、人民至上、理论创新、独立自主、中国道路、胸怀天下、开拓创新、敢于斗争、统一战线、自我革命。"],
            ],
        },
        {
            "ch": "ch10",
            "sortYear": 2022.10,
            "date": "2022年10月16日",
            "title": "文献：党的二十大报告《高举中国特色社会主义伟大旗帜 为全面建设社会主义现代化国家而团结奋斗》",
            "source": "中共二十大 · 共产党员网/新华社",
            "file": "cpc20.html",
            "start": "同志们：",
            "end": ("发布时间：",),
            "tr": "党的二十大报告系统阐述了新时代十年的伟大变革、马克思主义中国化时代化新境界、中国式现代化的中国特色与本质要求，确立了全面建成社会主义现代化强国“两步走”战略安排和新时代新征程党的中心任务。",
            "bg": "2022年10月16日习近平在中国共产党第二十次全国代表大会上的报告，2022年10月25日新华社受权发布。",
            "meta_g": [
                ["报告时间", "2022年10月16日"],
                ["中心任务", "团结带领全国各族人民全面建成社会主义现代化强国、实现第二个百年奋斗目标，以中国式现代化全面推进中华民族伟大复兴。"],
                ["六个必须坚持", "必须坚持人民至上、自信自立、守正创新、问题导向、系统观念、胸怀天下。"],
                ["战略安排", "2020—2035年基本实现社会主义现代化；2035年—本世纪中叶建成富强民主文明和谐美丽的社会主义现代化强国。"],
            ],
        },
        {
            "ch": "ch10",
            "sortYear": 2024.7,
            "date": "2024年7月18日",
            "title": "文献：《中共中央关于进一步全面深化改革 推进中国式现代化的决定》",
            "source": "中共二十届三中全会 · 共产党员网/新华社",
            "file": "plenum20_3.html",
            "start": "（2024年7月18日中国共产党第二十届",
            "end": ("发布时间：",),
            "tr": "二十届三中全会《决定》锚定2035年基本实现社会主义现代化目标，重点部署未来五年的重大改革举措，提出到2029年中华人民共和国成立80周年时完成300多项重要改革任务，是新时代新征程推动全面深化改革向广度和深度进军的纲领性文件。",
            "bg": "2024年7月18日中国共产党第二十届中央委员会第三次全体会议通过，收录自共产党员网权威全文。",
            "meta_g": [
                ["通过时间", "2024年7月18日"],
                ["总目标", "继续完善和发展中国特色社会主义制度，推进国家治理体系和治理能力现代化。"],
                ["“七个聚焦”", "聚焦构建高水平社会主义市场经济体制、全过程人民民主、社会主义文化强国、提高人民生活品质、美丽中国、更高水平平安中国、提高党的领导水平。"],
            ],
        },
        {
            "ch": "ch10",
            "sortYear": 2025.10,
            "date": "2025年10月23日",
            "title": "文献：《中国共产党第二十届中央委员会第四次全体会议公报》",
            "source": "中共二十届四中全会 · 共产党员网/新华社",
            "file": "plenum20_4.html",
            "start": "（2025年10月23日中国共产党第二十届",
            "end": ("发布时间：",),
            "tr": "二十届四中全会审议通过关于制定国民经济和社会发展第十五个五年规划的建议，为“十五五”时期发展擘画宏伟蓝图，强调加快发展新质生产力、建设强大国内市场与推进中国式现代化建设。",
            "bg": "2025年10月20日至23日在北京举行，2025年10月23日全会通过公报。",
            "meta_g": [
                ["召开时间", "2025年10月20日—23日"],
                ["主要议题", "审议通过制定国民经济和社会发展第十五个五年规划的建议。"],
                ["核心导向", "因地制宜发展新质生产力、构建新发展格局、扎实推进共同富裕。"],
            ],
        },
        {
            "ch": "ch10",
            "sortYear": 2026.10,
            "date": "2026年10月29日",
            "title": "文献：《中国共产党第二十届中央委员会第五次全体会议公报》",
            "source": "中共二十届五中全会 · 共产党员网/新华社",
            "file": "plenum20_5.html",
            "start": "（2026年10月",
            "end": ("发布时间：",),
            "tr": "二十届五中全会系统阐述习近平党建思想，部署持之以恒推进全面从严治党、深入推进新时代党的建设新的伟大工程，为以中国式现代化全面推进强国建设、民族复兴伟业提供坚强政治保障。",
            "bg": "2026年10月在北京举行，2026年10月29日新华社受权发布公报全文。",
            "meta_g": [
                ["发布时间", "2026年10月29日"],
                ["核心主题", "持之以恒推进全面从严治党，深入推进新时代党的建设新的伟大工程。"],
                ["理论成果", "系统阐发习近平党建思想的丰富内涵与指导地位。"],
            ],
        },
    ]

    docs: list[dict] = []
    for sp in specs:
        lines = extract_slice(sp["file"], sp["start"], sp["end"])
        body = "\n\n".join(clean_plain(ln) for ln in lines if clean_plain(ln))
        # 剔除多余尾部杂质
        if sp["ch"] == "ch10" and sp["file"] == "res_2021.html":
            body = re.split(r"\n+相关阅读推荐|\n+外交部\n+国防部", body)[0].strip()
        glosses = list(sp["meta_g"])
        for h in extract_doc_headings(lines, limit=12 - len(glosses)):
            if all(g[0] != h[0] for g in glosses):
                glosses.append(h)
        docs.append({
            "ch": sp["ch"],
            "sortYear": sp["sortYear"],
            "cat": "重要文献与理论纲领",
            "title": sp["title"],
            "a": f"{sp['date']} · {sp['source']}",
            "t": body,
            "tr": sp["tr"],
            "g": glosses,
            "bg": sp["bg"],
        })
    return docs


def build_chronicle_volumes() -> list[dict]:
    """将《中国共产党一百年大事记》（1921—2021）与《中华人民共和国大事记》（1949—2019）按章节分卷。"""
    ccp_by_yr = parse_chronicle_years("ccp_100y.html", is_cn_year=False)
    prc_by_yr = parse_chronicle_years("prc_70y.html", is_cn_year=True)

    ccp_ranges = [
        ("ch04", 1921, 1927, "党史大事记：1921—1927年（建党与大革命时期）"),
        ("ch05", 1928, 1931, "党史大事记：1928—1931年（井冈山与苏区开辟）"),
        ("ch05", 1932, 1936, "党史大事记：1932—1936年（反“围剿”、长征与遵义会议）"),
        ("ch06", 1937, 1940, "党史大事记：1937—1940年（全面抗战爆发与敌后战场开辟）"),
        ("ch06", 1941, 1944, "党史大事记：1941—1944年（敌后艰苦抗战与延安整风）"),
        ("ch07", 1945, 1947, "党史大事记：1945—1947年（抗战胜利、七大与解放战争初期）"),
        ("ch07", 1948, 1949, "党史大事记：1948—1949年（三大战役、七届二中全会与新中国成立）"),
        ("ch08", 1950, 1956, "党史大事记：1950—1956年（抗美援朝、土地改革与社会主义改造）"),
        ("ch08", 1957, 1965, "党史大事记：1957—1965年（全面建设社会主义的十年探索）"),
        ("ch08", 1966, 1976, "党史大事记：1966—1976年（“文化大革命”时期与艰难支撑）"),
        ("ch09", 1977, 1984, "党史大事记：1977—1984年（拨乱反正、十一届三中全会与改革起步）"),
        ("ch09", 1985, 1991, "党史大事记：1985—1991年（城市改革、十三大与应对风浪）"),
        ("ch09", 1992, 1997, "党史大事记：1992—1997年（南方谈话、十四大、十五大与香港回归）"),
        ("ch09", 1998, 2002, "党史大事记：1998—2002年（入世、澳门回归与“三个代表”重要思想）"),
        ("ch09", 2003, 2011, "党史大事记：2003—2011年（科学发展观、北京奥运与全面建设小康）"),
        ("ch10", 2012, 2016, "党史大事记：2012—2016年（十八大、全面深化改革与“四个全面”）"),
        ("ch10", 2017, 2021, "党史大事记：2017—2021年6月（十九大、脱贫攻坚与建党百年）"),
    ]

    prc_ranges = [
        ("ch08", 1949, 1956, "新中国大事记：1949—1956年（政权巩固与社会主义制度建立）"),
        ("ch08", 1957, 1965, "新中国大事记：1957—1965年（国民经济调整与“两弹一星”奠基）"),
        ("ch08", 1966, 1976, "新中国大事记：1966—1976年（曲折探索与重大外交科技突破）"),
        ("ch09", 1977, 1989, "新中国大事记：1977—1989年（改革开放启动与特区建设）"),
        ("ch09", 1990, 2000, "新中国大事记：1990—2000年（社会主义市场经济体制确立与港澳回归）"),
        ("ch09", 2001, 2011, "新中国大事记：2001—2011年（加入WTO、抗震救灾与经济腾飞）"),
        ("ch10", 2012, 2019, "新中国大事记：2012—2019年9月（新时代历史性成就与变革）"),
    ]

    out: list[dict] = []

    def emit(by_yr, ranges, book_name, source_label):
        for cid, y1, y2, title in ranges:
            paras: list[str] = []
            year_stats: list[list[str]] = []
            for y in range(y1, y2 + 1):
                y_lines = by_yr.get(y, [])
                if not y_lines:
                    continue
                paras.append(f"【{y}年】")
                first_clean = ""
                for ln in y_lines:
                    c = clean_plain(ln)
                    if c:
                        paras.append(c)
                        if not first_clean and len(c) >= 12:
                            first_clean = c
                snippet = (first_clean[:56] + "…") if len(first_clean) > 56 else first_clean
                year_stats.append([f"{y}年（{len(y_lines)}条）", snippet or f"收录{y}年官方编年史事。"])
            if not paras:
                continue
            body = "\n\n".join(paras)
            # 按年份做紧凑排版（同一年份条目单换行）
            compact = []
            for p in paras:
                if p.startswith("【") and p.endswith("】"):
                    if compact:
                        compact.append("")
                    compact.append(p)
                else:
                    compact.append(p)
            body = "\n".join(compact)
            out.append({
                "ch": cid,
                "sortYear": y1 + 0.05,
                "cat": "重要文献与理论纲领",
                "title": title,
                "a": f"{y1}—{y2} · {source_label}",
                "t": body,
                "tr": f"本卷收录中共中央党史和文献研究院编撰《{book_name}》{y1}年至{y2}年官方编年全文，可按年月逐条检索核对重大史实与时间节点。",
                "g": year_stats[:12],
                "bg": f"权威来源：中共中央党史和文献研究院《{book_name}》（新华社受权全文发布）。编年体裁与专题叙述互为补充，确保时间、数字与表述绝对准确。",
            })

    emit(ccp_by_yr, ccp_ranges, "中国共产党一百年大事记（1921年7月－2021年6月）", "中共中央党史和文献研究院")
    emit(prc_by_yr, prc_ranges, "中华人民共和国大事记（1949年10月－2019年9月）", "中共中央党史和文献研究院")
    return out


def map_spark_event_to_chapter(ev: dict) -> str | None:
    yr = int(ev.get("year") or 0)
    mo = int(ev.get("month") or 1)
    title = str(ev.get("title") or "").strip()
    if yr < 1919:
        # 1911—1918 的极少数条目已由 LATE_QING_TOPICS 深度专题覆盖，避免重复或碎片化
        return None
    if yr == 1919:
        return "ch04" if mo >= 5 or "五四" in title else "ch03"
    if 1920 <= yr <= 1926:
        return "ch04"
    if yr == 1927:
        if mo >= 8 or any(k in title for k in ("南昌起义", "八七会议", "秋收起义", "井冈山", "三湾改编", "广州起义")):
            return "ch05"
        return "ch04"
    if 1928 <= yr <= 1936:
        return "ch05"
    if 1937 <= yr <= 1944:
        return "ch06"
    if yr == 1945:
        if mo >= 9 or any(k in title for k in ("重庆谈判", "双十协定", "解放区")):
            return "ch07"
        return "ch06"
    if 1946 <= yr <= 1948:
        return "ch07"
    if yr == 1949:
        if mo >= 10 or any(k in title for k in ("开国大典", "新中国成立", "中华人民共和国成立")):
            return "ch08"
        return "ch07"
    if 1950 <= yr <= 1977:
        return "ch08"
    if 1978 <= yr <= 2011:
        return "ch09"
    if yr == 2012:
        if mo >= 11 or "十八大" in title:
            return "ch10"
        return "ch09"
    if yr >= 2013:
        return "ch10"
    return None


def classify_spark_cat(title: str, desc: str) -> str:
    txt = title
    if any(k in txt for k in ("决议", "报告", "宣言", "讲话", "文章", "发表", "出版", "选集", "论持久战", "星星之火", "新民主主义论", "论联合政府", "实践是检验真理", "宪法", "基本法", "白皮书", "纲领", "决定")):
        if any(k in txt for k in ("全会", "会议", "代表大会", "全国人大", "政协", "一大", "二大", "三大", "四大", "五大", "六大", "七大", "八大", "十二大", "十三大", "十四大", "十五大", "十六大", "十七大", "十八大", "十九大", "二十大")):
            return "关键会议与政治路线"
        return "重要文献与理论纲领"
    if any(k in txt for k in ("全会", "会议", "代表大会", "全国人大", "政协", "一大", "二大", "三大", "四大", "五大", "六大", "七大", "八大", "九大", "十大", "十一大", "十二大", "十三大", "十四大", "十五大", "十六大", "十七大", "十八大", "十九大", "二十大", "谈判", "协定", "规划", "计划")):
        return "关键会议与政治路线"
    if any(k in txt for k in ("战争", "起义", "战役", "长征", "事变", "反击", "斗争", "大罢工", "海战", "抗战", "大战", "会师", "解放", "渡江", "保卫战", "挺进", "进军", "暴动", "伏击", "改编", "阅兵", "抗美援朝", "平型关", "百团大战", "台儿庄", "淞沪")):
        return "武装斗争与重要战役"
    return "重大事件与社会变迁"


def build_spark_entries() -> list[dict]:
    data = json.loads(SPARK_JSON.read_text(encoding="utf-8"))
    events = data.get("events") or []
    out: list[dict] = []

    # 这些已在 CURATED_SPECIAL 深度专题中完整呈现，不重复塞短条
    skip_titles = {
        "香港回归祖国",
        "澳门回归祖国",
        "我国第一颗原子弹爆炸成功",
        "脱贫攻坚战全面胜利",
    }

    for ev in events:
        cid = map_spark_event_to_chapter(ev)
        if not cid:
            continue
        title = clean_plain(ev.get("title") or "")
        if not title or title in skip_titles:
            continue
        yr = int(ev.get("year") or 0)
        mo = int(ev.get("month") or 0)
        day = int(ev.get("day") or 0)
        date_str = f"{yr}年{mo}月{day}日" if (yr and mo and day) else (f"{yr}年{mo}月" if (yr and mo) else f"{yr}年")

        desc = clean_plain(ev.get("desc") or "")
        bg_raw = clean_plain(ev.get("bg") or "")
        sig = clean_plain(ev.get("significance") or "")
        quotes = [clean_plain(q) for q in (ev.get("quotes") or []) if clean_plain(q)]

        raw_figures = [clean_plain(f) for f in (ev.get("figures") or []) if clean_plain(f)]
        # 剔除因现代纪念文章抓取混入的非当事记者或跨时代人物姓名
        journalist_noise = {"郭芮汐", "王一帆", "许建文", "徐瑶", "石光辉", "刘上靖"}
        figures = []
        for fn in raw_figures:
            if fn in journalist_noise:
                continue
            if yr < 1989 and fn == "江泽民":
                continue
            if yr < 1992 and fn == "胡锦涛":
                continue
            if yr < 2002 and fn == "习近平":
                continue
            if fn not in figures:
                figures.append(fn)

        raw_cite = ev.get("srcCite")
        if isinstance(raw_cite, list):
            cite_parts = [clean_plain(x) for x in raw_cite if clean_plain(x)]
            src_cite = "；".join(cite_parts)
        else:
            src_cite = clean_plain(raw_cite or "")
        # 去掉纯网址前缀后的冗余引号括号
        src_cite = re.sub(r"^\[['\"]|['\"]\]$", "", src_cite).strip()

        source = clean_plain(ev.get("source") or "《中国共产党简史》")
        raw_tags = ev.get("tags")
        tag_vals: list[str] = []
        if isinstance(raw_tags, dict):
            for tk in ("period", "nature", "theme"):
                tv = clean_plain(raw_tags.get(tk) or "")
                if tv and tv not in tag_vals:
                    tag_vals.append(tv)
        elif isinstance(raw_tags, list):
            tag_vals = [clean_plain(tg) for tg in raw_tags if clean_plain(tg)]

        # 刻意跳过 ocrDesc（避免 OCR 错字噪声如“人和2庆ee友”）
        paras: list[str] = []
        if desc:
            paras.append(desc)
        if bg_raw and bg_raw != desc:
            paras.append(bg_raw)
        if sig and sig != desc and sig != bg_raw:
            paras.append(f"【历史意义】{sig}")
        if quotes:
            # 最多附3条权威原始引述
            q_lines = [f"“{q.strip('“”\"')}”" for q in quotes[:3]]
            paras.append("【相关史料引述】\n" + "\n".join(q_lines))

        body = "\n\n".join(paras).strip()
        if len(body) < 80:
            continue

        # 右侧词条：严格提供不与正文整段重复的“时间/人物/分期主题/文献出处”伴读卡片
        glosses: list[list[str]] = [["发生时间", date_str]]
        if figures:
            glosses.append(["核心人物", "、".join(figures[:8])])
        if tag_vals:
            glosses.append(["历史分期与主题", " · ".join(tag_vals)])
        if src_cite:
            glosses.append(["文献出处", src_cite[:180]])
        elif source:
            glosses.append(["史料来源", source])

        tr = sig if sig else (desc if desc else body[:180])
        bg_parts = [f"史料来源：{source}"]
        if src_cite:
            bg_parts.append(f"具体引注：{src_cite}")
        if figures:
            bg_parts.append(f"关联人物：{'、'.join(figures[:8])}")
        bg_parts.append("历史口径：依据《中国近现代史纲要》（2023年版）、《中国共产党简史》及党的三个历史决议整理。")

        sort_yr = yr + (mo / 100.0) + (day / 10000.0)
        cat = classify_spark_cat(title, desc)
        out.append({
            "ch": cid,
            "sortYear": sort_yr,
            "cat": cat,
            "title": f"{title}（{yr}）" if yr else title,
            "raw_title": title,
            "a": f"{date_str} · {source.split('+')[0].strip()}",
            "t": body,
            "tr": tr,
            "g": glosses,
            "bg": "\n".join(bg_parts),
        })
    return out


def build_chapter_overviews(ch_notes: dict[str, list[str]]) -> list[dict]:
    out: list[dict] = []
    for _pk, _pname, cid, _cname in CHAPTERS:
        notes_lines = ch_notes.get(cid, [])
        clean_lines = []
        glosses: list[list[str]] = []
        seen_k = set()
        for ln in notes_lines:
            plain = re.sub(r"\*\*(.*?)\*\*", r"\1", ln).strip()
            plain = re.sub(r"^\d+[\.、]\s*", "", plain)
            plain = clean_plain(plain)
            if not plain or len(plain) < 4:
                continue
            clean_lines.append(plain)
            # 只提取短标题式名词定义，防止与正文整段重复
            m_kw = re.match(r"^([^，。；：:（）()]{2,14})(?:是|指的是|标志着)[：:]?\s*(.{6,100}[。！]?)", plain)
            if m_kw and len(glosses) < 12:
                k = m_kw.group(1).strip("“”\"《》 ")
                v = m_kw.group(2).strip()
                if k and k not in seen_k and v not in (plain,):
                    seen_k.add(k)
                    glosses.append([k, v])
        # 全量保留，不再截断 [:50]
        body_text = "\n\n".join(clean_lines)
        if not body_text:
            continue
        if not glosses:
            glosses = [["编撰依据", "统编教材《中国近现代史纲要》（2023年版）"]]
        out.append({
            "ch": cid,
            "sortYear": -1,
            "cat": "重大事件与社会变迁",
            "title": f"{CHAPTER_FULL_NAMES[cid]} · 本章综述与要点",
            "a": "统编教材《中国近现代史纲要》（2023年版）",
            "t": body_text,
            "tr": f"本章系统梳理{CHAPTER_FULL_NAMES[cid]}的历史背景、主要矛盾演进与核心历史结论，作为各专题条目的总纲。",
            "g": glosses,
            "bg": "依据中央马克思主义理论研究和建设工程重点教材《中国近现代史纲要》（2023年版）全量整理，坚持唯物史观与正确党史观。",
        })
    return out


def main() -> None:
    print("Building authoritative Modern Chinese History knowledge base...")
    ch_notes = parse_politics_chapters()

    grouped: dict[str, list[dict]] = defaultdict(list)

    overviews = build_chapter_overviews(ch_notes)
    for it in overviews:
        grouped[it["ch"]].append(it)

    for sup in LATE_QING_TOPICS + CURATED_SPECIAL:
        grouped[sup["ch"]].append({
            "sortYear": sup["sortYear"],
            "cat": sup["cat"],
            "title": sup["title"],
            "a": f"{sup['date']} · {CHAPTER_FULL_NAMES[sup['ch']].split('（')[0]}",
            "t": sup["t"],
            "tr": sup["tr"],
            "g": sup["g"],
            "bg": sup["bg"],
        })

    docs = build_official_documents()
    for it in docs:
        grouped[it["ch"]].append(it)

    chronicles = build_chronicle_volumes()
    for it in chronicles:
        grouped[it["ch"]].append(it)

    spark_items = build_spark_entries()
    seen_titles: set[str] = {it["title"] for lst in grouped.values() for it in lst}
    kept_spark = 0
    for it in spark_items:
        if it["title"] in seen_titles:
            continue
        seen_titles.add(it["title"])
        grouped[it["ch"]].append(it)
        kept_spark += 1

    # 写入输出目录
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for old_f in DATA_DIR.glob("*.json"):
        old_f.unlink()

    curriculum = []
    lesson_map = {}
    meta_map = {}
    wid_counter = 1
    total_count = 0
    total_chars = 0

    cat_order = (
        "重大事件与社会变迁",
        "关键会议与政治路线",
        "武装斗争与重要战役",
        "重要文献与理论纲领",
    )

    for _pk, part_name, cid, cname in CHAPTERS:
        items = grouped.get(cid, [])
        if not items:
            continue
        # 本章综述放最前，其余按时间顺序排列
        items.sort(key=lambda x: (0 if x["sortYear"] == -1 else 1, x["sortYear"], x["title"]))

        by_cat: dict[str, list[dict]] = defaultdict(list)
        for it in items:
            by_cat[it["cat"]].append(it)

        categories = []
        chunk_obj = {}
        ch_chars = 0
        for cat in cat_order:
            cat_items = by_cat.get(cat, [])
            if not cat_items:
                continue
            titles = []
            for idx_in_cat, it in enumerate(cat_items):
                wid = f"mh{wid_counter:04d}"
                wid_counter += 1
                uid = f"{cid}_{cat}_{idx_in_cat}"
                titles.append(it["title"])
                lesson_map[uid] = wid
                meta_map[wid] = [it["a"], 1]
                chunk_obj[wid] = {
                    "a": it["a"],
                    "t": it["t"],
                    "tr": it["tr"],
                    "g": it["g"],
                    "bg": it["bg"],
                }
                total_count += 1
                ch_chars += len(it["t"])
            categories.append({"type": cat, "label": cat, "items": titles})

        (DATA_DIR / f"{cid}.json").write_text(
            json.dumps(chunk_obj, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        curriculum.append({
            "id": cid,
            "stage": part_name,
            "grade": cname,
            "categories": categories,
        })
        total_chars += ch_chars
        print(f"  {cid} ({cname}): {len(chunk_obj)} items, {ch_chars:,} body chars")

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

    total_kb = sum(p.stat().st_size for p in DATA_DIR.glob("*.json")) / 1024
    print(
        f"Done! 10 chapters, {total_count} entries "
        f"(overviews={len(overviews)}, curated={len(LATE_QING_TOPICS)+len(CURATED_SPECIAL)}, "
        f"official_docs={len(docs)}, chronicles={len(chronicles)}, spark_events={kept_spark}), "
        f"body_chars={total_chars:,}, size={total_kb:.1f} KB ({total_kb/1024:.2f} MB)"
    )

    today = datetime.now().strftime("%Y-%m-%d")
    pack_meta = {
        "title": "中国近现代史纲要（1840—今）",
        "category": "历史与政治",
        "tags": ["近代史", "党史", "大事记", "历史决议"],
        "summary": (
            f"以2023年版《中国近现代史纲要》、《中国共产党简史》、中共中央党史和文献研究院"
            f"《中国共产党一百年大事记》《中华人民共和国大事记》及党的三个历史决议、二十大报告、"
            f"二十届三至五中全会文献为主体，共 {total_count} 个权威专题与原始文献（约 {total_chars // 10000} 万字）。"
        ),
        "type": "app",
        "engine": "corpus",
        "dataBase": "./data",
        "corpus": {
            "format": "curriculum-sharded",
            "autoPreload": True,
            "wrapTitleBookMarks": False,
            "allGroupsLabel": "全部十个历史章节",
            "unitLabel": "专题",
            "searchPlaceholder": "搜索事件、条约、会议、文献、大事记或人物…",
            "authorFallback": "中国近现代史",
            "categories": [
                ["ALL", "全部专题"],
                ["重大事件与社会变迁", "重大事件与社会变迁"],
                ["关键会议与政治路线", "关键会议与政治路线"],
                ["武装斗争与重要战役", "武装斗争与重要战役"],
                ["重要文献与理论纲领", "重要文献与理论纲领"],
            ],
            "classicalCategories": [],
            "centerPoetryCategories": [],
            "sections": {
                "paneTitle": "脉络要点、词条与历史评价",
                "translation": "核心脉络与结论",
                "gloss": "关键概念与伴读卡片",
                "glossModern": "关键概念与伴读卡片",
                "background": "史料来源与历史评价",
                "empty": "暂无附加说明。",
            },
        },
        "stats": f"{total_count} 专题 · 约 {total_chars // 10000} 万字",
        "updated": today,
        "pinned": True,
        "order": 3,
    }
    (OUT_DIR / "meta.json").write_text(
        json.dumps(pack_meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Wrote {OUT_DIR / 'meta.json'}")


if __name__ == "__main__":
    main()
