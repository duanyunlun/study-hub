#!/usr/bin/env python3
"""构建《唐诗宋词全鉴（按大家分）》语料知识包：lib/tang-song-shici/data/。

数据源（需预先下载至 /tmp/study_hub_etl/）：
- /tmp/study_hub_etl/gushiwen/gushiwen.json.gz
- /tmp/study_hub_etl/aopao/guwen*.json (JSON Lines)
- /tmp/study_hub_etl/aopao/writer*.json (JSON Lines)
"""

from __future__ import annotations

import gzip
import html
import json
import re
from collections import defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "lib" / "tang-song-shici"
DATA_DIR = OUT_DIR / "data"
GUSHIWEN_GZ = Path("/tmp/study_hub_etl/gushiwen/gushiwen.json.gz")
AOPAO_DIR = Path("/tmp/study_hub_etl/aopao")

# 按人物分组（保持朝代与文学史顺序）
GROUP_DEFS = [
    # 初唐与盛唐
    ("early_tang", "初唐与盛唐", "wangbo", "王勃", "唐", ["王勃"]),
    ("early_tang", "初唐与盛唐", "luobinwang", "骆宾王", "唐", ["骆宾王"]),
    ("early_tang", "初唐与盛唐", "chenziang", "陈子昂", "唐", ["陈子昂"]),
    ("early_tang", "初唐与盛唐", "zhangruoxu", "张若虚", "唐", ["张若虚"]),
    ("early_tang", "初唐与盛唐", "wangzhihuan", "王之涣", "唐", ["王之涣"]),
    ("early_tang", "初唐与盛唐", "menghaoran", "孟浩然", "唐", ["孟浩然"]),
    ("early_tang", "初唐与盛唐", "wangchangling", "王昌龄", "唐", ["王昌龄"]),
    ("early_tang", "初唐与盛唐", "wangwei", "王维", "唐", ["王维"]),
    ("early_tang", "初唐与盛唐", "libai", "李白", "唐", ["李白"]),
    ("early_tang", "初唐与盛唐", "gaoshi", "高适", "唐", ["高适"]),
    ("early_tang", "初唐与盛唐", "censhen", "岑参", "唐", ["岑参"]),
    ("early_tang", "初唐与盛唐", "dufu", "杜甫", "唐", ["杜甫"]),
    ("early_tang", "初唐与盛唐", "zhangji_tang", "张继", "唐", ["张继"]),
    ("early_tang", "初唐与盛唐", "liuchangqing", "刘长卿", "唐", ["刘长卿"]),
    ("early_tang", "初唐与盛唐", "weiyingwu", "韦应物", "唐", ["韦应物"]),
    # 中唐与晚唐
    ("mid_late_tang", "中唐与晚唐", "mengjiao", "孟郊", "唐", ["孟郊"]),
    ("mid_late_tang", "中唐与晚唐", "hanyu", "韩愈", "唐", ["韩愈"]),
    ("mid_late_tang", "中唐与晚唐", "liuyuxi", "刘禹锡", "唐", ["刘禹锡"]),
    ("mid_late_tang", "中唐与晚唐", "baijuyi", "白居易", "唐", ["白居易"]),
    ("mid_late_tang", "中唐与晚唐", "liuzongyuan", "柳宗元", "唐", ["柳宗元"]),
    ("mid_late_tang", "中唐与晚唐", "yuanzhen", "元稹", "唐", ["元稹"]),
    ("mid_late_tang", "中唐与晚唐", "zhangji_mid", "张籍", "唐", ["张籍"]),
    ("mid_late_tang", "中唐与晚唐", "wangjian", "王建", "唐", ["王建"]),
    ("mid_late_tang", "中唐与晚唐", "jiadao", "贾岛", "唐", ["贾岛"]),
    ("mid_late_tang", "中唐与晚唐", "liyi", "李益", "唐", ["李益"]),
    ("mid_late_tang", "中唐与晚唐", "lihe", "李贺", "唐", ["李贺"]),
    ("mid_late_tang", "中唐与晚唐", "dumu", "杜牧", "唐", ["杜牧"]),
    ("mid_late_tang", "中唐与晚唐", "wentingyun", "温庭筠", "唐", ["温庭筠"]),
    ("mid_late_tang", "中唐与晚唐", "lishangyin", "李商隐", "唐", ["李商隐"]),
    ("mid_late_tang", "中唐与晚唐", "weizhuang", "韦庄", "唐", ["韦庄"]),
    ("mid_late_tang", "中唐与晚唐", "duxunhe", "杜荀鹤", "唐", ["杜荀鹤"]),
    ("mid_late_tang", "中唐与晚唐", "luoyin", "罗隐", "唐", ["罗隐"]),
    # 五代名家
    ("wudai", "五代名家", "liyu", "李煜", "五代", ["李煜"]),
    ("wudai", "五代名家", "fengyansi", "冯延巳", "五代", ["冯延巳"]),
    ("wudai", "五代名家", "sunguangxian", "孙光宪", "五代", ["孙光宪"]),
    # 北宋大家
    ("north_song", "北宋大家", "linbu", "林逋", "北宋", ["林逋"]),
    ("north_song", "北宋大家", "fanzhongyan", "范仲淹", "北宋", ["范仲淹"]),
    ("north_song", "北宋大家", "liuyong", "柳永", "北宋", ["柳永"]),
    ("north_song", "北宋大家", "yanshu", "晏殊", "北宋", ["晏殊"]),
    ("north_song", "北宋大家", "ouyangxiu", "欧阳修", "北宋", ["欧阳修"]),
    ("north_song", "北宋大家", "zenggong", "曾巩", "北宋", ["曾巩"]),
    ("north_song", "北宋大家", "wanganshi", "王安石", "北宋", ["王安石"]),
    ("north_song", "北宋大家", "yanjidao", "晏几道", "北宋", ["晏几道"]),
    ("north_song", "北宋大家", "sushi", "苏轼", "北宋", ["苏轼"]),
    ("north_song", "北宋大家", "suzhe", "苏辙", "北宋", ["苏辙"]),
    ("north_song", "北宋大家", "huangtingjian", "黄庭坚", "北宋", ["黄庭坚"]),
    ("north_song", "北宋大家", "qinguan", "秦观", "北宋", ["秦观"]),
    ("north_song", "北宋大家", "hezhu", "贺铸", "北宋", ["贺铸"]),
    ("north_song", "北宋大家", "zhoubangyan", "周邦彦", "北宋", ["周邦彦"]),
    # 南宋大家
    ("south_song", "南宋大家", "liqingzhao", "李清照", "南宋", ["李清照"]),
    ("south_song", "南宋大家", "yuefei", "岳飞", "南宋", ["岳飞"]),
    ("south_song", "南宋大家", "chenyuyi", "陈与义", "南宋", ["陈与义"]),
    ("south_song", "南宋大家", "luyou", "陆游", "南宋", ["陆游"]),
    ("south_song", "南宋大家", "yangwanli", "杨万里", "南宋", ["杨万里"]),
    ("south_song", "南宋大家", "fanchengda", "范成大", "南宋", ["范成大"]),
    ("south_song", "南宋大家", "zhuxi", "朱熹", "南宋", ["朱熹"]),
    ("south_song", "南宋大家", "zhangxiaoxiang", "张孝祥", "南宋", ["张孝祥"]),
    ("south_song", "南宋大家", "xinqiji", "辛弃疾", "南宋", ["辛弃疾"]),
    ("south_song", "南宋大家", "jiangkui", "姜夔", "南宋", ["姜夔"]),
    ("south_song", "南宋大家", "liukezhuang", "刘克庄", "南宋", ["刘克庄"]),
    ("south_song", "南宋大家", "wuwenying", "吴文英", "南宋", ["吴文英"]),
    ("south_song", "南宋大家", "wentianxiang", "文天祥", "南宋", ["文天祥"]),
]

AUTHOR_TO_GROUP: dict[str, tuple[str, str]] = {}
for _stage_key, _stage_name, gid, _gname, dyn_label, names in GROUP_DEFS:
    for n in names:
        AUTHOR_TO_GROUP[n] = (gid, dyn_label)

# 初盛唐常见未单列诗人（用于合集分流）
EARLY_TANG_AUTHORS = {
    "张九龄", "贺知章", "宋之问", "沈佺期", "杨炯", "卢照邻", "王翰", "崔颢",
    "常建", "储光羲", "李颀", "綦毋潜", "王湾", "祖咏", "张旭", "丘为", "裴迪",
    "严维", "张谓", "司空曙", "李端", "卢纶", "韩翃", "钱起", "耿湋", "崔曙",
    "孟云卿", "元结", "萧颖士", "张志和", "顾况", "戴叔伦", "白敏中", "柳中庸",
    "王烈", "虞世南", "魏徵", "上官婉儿", "李隆基", "李世民", "寒山", "王梵志",
    "崔护", "李频", "张乔", "陈陶", "施肩吾", "朱庆余",
}

SOUTH_SONG_AUTHORS = {
    "姜夔", "吴文英", "史达祖", "周密", "王沂孙", "张炎", "蒋捷", "陈亮",
    "吕本中", "曾几", "萧德藻", "叶适", "韩元吉", "戴复古", "赵师秀", "徐照",
    "翁卷", "徐玑", "严羽", "高翥", "叶绍翁", "林升", "雷震", "郑思肖",
    "汪元量", "谢翱", "文天祥", "刘过", "卢祖皋", "吴潜", "陆九渊", "张栻",
    "洪适", "李纲", "宗泽", "胡铨", "虞允文", "韩世忠", "赵鼎", "李弥逊",
    "朱敦儒", "向子諲", "陈克", "张元干", "葛立方", "周紫芝", "袁去华", "程垓",
    "谢逸", "蔡伸", "吕渭老", "范成大", "杨万里", "陆游", "辛弃疾", "刘克庄",
    "朱淑真", "吴淑姬", "魏夫人", "张玉娘", "严蕊", "周文璞", "刘辰翁", "方岳",
}

NORTH_SONG_AUTHORS = {
    "王禹偁", "寇准", "钱惟演", "杨亿", "梅尧臣", "苏舜钦", "宋祁", "张先",
    "司马光", "程颢", "邵雍", "沈括", "张载", "苏洵", "曾巩", "文同", "王令",
    "晁补之", "张耒", "陈师道", "李之仪", "舒亶", "米芾", "赵佶", "李纲",
    "蔡京", "周紫芝", "汪藻", "孔平仲", "王观", "毛滂", "晁端礼", "赵令畤",
    "万俟咏", "曹组", "蔡确", "吕蒙正", "范纯仁", "韩琦", "富弼", "石延年",
    "穆修", "林逋", "柳永", "晏殊", "欧阳修", "王安石", "晏几道", "苏轼",
    "苏辙", "黄庭坚", "秦观", "贺铸", "周邦彦",
}

CIPAI_WORDS = {
    "蝶恋花", "念奴娇", "水调歌头", "满江红", "沁园春", "菩萨蛮", "浣溪沙",
    "西江月", "临江仙", "虞美人", "清平乐", "如梦令", "声声慢", "一剪梅",
    "江城子", "青玉案", "永遇乐", "破阵子", "雨霖铃", "定风波", "卜算子",
    "鹊桥仙", "踏莎行", "八声甘州", "望海潮", "满庭芳", "贺新郎", "摸鱼儿",
    "水龙吟", "桂枝香", "扬州慢", "暗香", "疏影", "齐天乐", "兰陵王",
    "苏幕遮", "渔家傲", "醉花阴", "武陵春", "忆江南", "忆秦娥", "相见欢",
    "浪淘沙", "采桑子", "点绛唇", "减字木兰花", "玉楼春", "鹧鸪天", "南乡子",
    "阮郎归", "诉衷情", "长相思", "更漏子", "南歌子", "生查子", "朝中措",
    "卜算子", "钗头凤", "丑奴儿", "贺新凉", "洞仙歌", "夜游宫", "风入松",
    "解连环", "瑞鹤仙", "高阳台", "眉妩", "一萼红", "好事近", "眼儿媚",
    "摊破浣溪沙", "木兰花慢", "木兰花", "天仙子", "御街行", "少年游", "千秋岁",
    "喝火令", "太常引", "忆王孙", "定西番", "望江南", "花非花", "小重山",
    "锦缠道", "祝英台近", "青门引", "行香子", "八六子", "倾杯", "双双燕",
    "惜红衣", "长亭怨慢", "翠楼吟", "莺啼序", "金缕曲", "唐多令", "柳梢青",
    "喜迁莺", "六州歌头", "汉宫春", "春光好", "乌夜啼", "捣练子", "诉衷情令",
    "渔歌子", "霜天晓角", "西河", "扫花游", "兰陵王慢", "过秦楼", "解语花",
    "蓦山溪", "倦寻芳", "尉迟杯", "大圣乐", "六丑", "花犯", "瑞龙吟", "拜星月慢",
    "忆旧游", "八节长欢", "西江月令", "昭君怨", "酒泉子", "河传", "蕃女怨",
    "女冠子", "诉衷情近", "荷叶杯", "杨柳枝", "竹枝", "忆汉月", "红林檎近",
    "石州慢", "曲玉管", "夜半乐", "戚氏", "凤箫吟", "满路花", "昼夜乐", "定风波令",
}

NOISE_LINE_PATTERNS = [
    re.compile(r"^参考资料[：:]*"),
    re.compile(r"^完善$"),
    re.compile(r"^展开阅读全文"),
    re.compile(r"^收起$"),
    re.compile(r"^[▲▼]+$"),
    re.compile(r"书法《.+?》"),
    re.compile(r"^\d+、\s*$"),
    re.compile(r"^[^\u4e00-\u9fff]{0,2}(?:出版社|中华书局|上海古籍|文学出版社|教育出版社|北京师范大学|人民文学)"),
    re.compile(r"^\d{4}\.\d{2}"),
    re.compile(r"^（[清唐宋明元汉]）.*著[；;].*出版社"),
    re.compile(r"^[（(].+[)）]．.+[：:].*出版社"),
    re.compile(r"^.+著[．.].*出版社"),
    re.compile(r"^整理者|^作者不详$"),
]

TAG_BR_RE = re.compile(r"<br\s*/?>|</?p[^>]*>|</?div[^>]*>|</li>|</tr>|</h[1-6]>", re.I)
TAG_ANY_RE = re.compile(r"<[^>]+>")
MULTI_NL_RE = re.compile(r"\n{3,}")
MULTI_SP_RE = re.compile(r"[ \t\u3000\xa0]{2,}")
REF_SPLIT_RE = re.compile(r"参考资料[：:]?\s*完善?")


def clean_html_text(raw: str) -> str:
    if not raw:
        return ""
    s = str(raw)
    s = REF_SPLIT_RE.split(s, maxsplit=1)[0]
    s = TAG_BR_RE.sub("\n", s)
    s = TAG_ANY_RE.sub("", s)
    s = html.unescape(s)
    s = s.replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ").replace("\u200b", "")
    # 去除爬取中混入的“书法作品”图片 alt 文本
    s = re.sub(r"[^\n。；]{0,12}书法《[^》]+》[^\n]{0,16}", "", s)
    s = s.replace("▲", "").replace("展开阅读全文", "")
    lines = []
    for ln in s.split("\n"):
        t = MULTI_SP_RE.sub(" ", ln).strip()
        if not t:
            if lines and lines[-1] != "":
                lines.append("")
            continue
        if any(p.search(t) for p in NOISE_LINE_PATTERNS):
            continue
        # 剔除单独出现的书目页码行
        if re.match(r"^(?:第\s*\d+\s*页|\d{1,4}\s*页?)$", t):
            continue
        lines.append(t)
    while lines and lines[-1] == "":
        lines.pop()
    while lines and lines[0] == "":
        lines.pop(0)
    out = "\n".join(lines)
    out = MULTI_NL_RE.sub("\n\n", out)
    # 清理乱码替换符
    out = out.replace("\ufffd", "")
    return out.strip()


def clean_poem_body(raw: str) -> str:
    text = clean_html_text(raw)
    if not text:
        return ""
    # 去掉末尾括号里的异文版本提示如 (倾耳听 一作：侧耳听)
    text = re.sub(r"\s*\([^)]{0,40}?(?:一作|通|亦作|或作)[：:][^)]{0,40}\)", "", text)
    lines = [ln.strip() for ln in text.split("\n") if ln.strip()]
    # 如果全部挤在 1 行里且长度超过 24 字，按句末标点拆行
    if len(lines) == 1 and len(lines[0]) > 24:
        split_lines = re.split(r"(?<=[。！？；])", lines[0])
        lines = [x.strip() for x in split_lines if x.strip()]
    return "\n".join(lines).strip()


def normalize_title(title: str) -> str:
    t = html.unescape(str(title or "")).strip()
    t = re.sub(r"\s+", " ", t)
    t = re.sub(r"（.*?）|\(.*?\)", "", t).strip()
    return t


def parse_translation_and_gloss(text: str) -> tuple[str, list[list[str]]]:
    """将古诗文网'译文及注释'文本拆分为 (白话译文, [[词条/典故, 解释], ...])。"""
    cleaned = clean_html_text(text)
    if not cleaned:
        return "", []

    # 查找'注释'/'韵译'/'意译'等分隔符
    trans_part = ""
    gloss_part = ""

    m_zhushi = re.search(r"(?:^|\n)\s*(?:注释|注解|字词注释|注释与典故|词语解释|典故|注)\s*[：:]*\s*(?:\n|$)", cleaned)
    if m_zhushi:
        trans_part = cleaned[: m_zhushi.start()].strip()
        gloss_part = cleaned[m_zhushi.end() :].strip()
    elif re.match(r"^(?:译文|白话译文|韵译|意译)\s*[：:]*\s*(?:\n|$)", cleaned):
        trans_part = cleaned
    else:
        trans_part = cleaned

    # 移除开头小标题“译文”
    trans_part = re.sub(r"^(?:白话译文|译文|散文译文|直译|韵译|意译)\s*[：:]*\s*\n?", "", trans_part).strip()
    trans_part = re.sub(r"\n{2,}", "\n", trans_part).strip()

    glosses = parse_gloss_lines(gloss_part)
    return trans_part, glosses


def parse_gloss_lines(gloss_part: str) -> list[list[str]]:
    if not gloss_part:
        return []
    glosses: list[list[str]] = []
    # 如果包含多条以①②③或（1）开头的说明且挤在同一行，先拆行
    gloss_part = re.sub(r"([。；])\s*(?=[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮])", r"\1\n", gloss_part)
    for raw_ln in gloss_part.split("\n"):
        ln = raw_ln.strip()
        if not ln:
            continue
        if re.match(r"^(?:注释|注解|词语解释)\s*[：:]*$", ln):
            continue
        # 去掉前缀序号 ① / （1） / 1. / 1、
        ln_norm = re.sub(r"^(?:[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]+|[（(]\d{1,2}[)）]|\d{1,2}[.、．])\s*", "", ln)
        # 匹配 "词条：解释" 或 "词条: 解释"
        m = re.match(r"^([^：:]{1,28})[：:]\s*(.+)$", ln_norm)
        if m:
            term = m.group(1).strip()
            expl = m.group(2).strip()
            # 过滤像“其一：...”这种整首解释无实质词条的情况仍保留；过滤空释义或超长冒号误切
            if term and expl:
                glosses.append([term, expl])
        elif glosses and not re.match(r"^[\d①-⑳]", ln):
            # 接续上一条注释的换行
            glosses[-1][1] = (glosses[-1][1] + " " + ln).strip()
        else:
            glosses.append(["注释说明", ln_norm])
    # 限制极长冗余注释条目数以控制体积
    return glosses[:80]


def pick_best_translation_gloss(sons: dict) -> tuple[str, list[list[str]]]:
    """从 sons dict 中挑选最干净完整的一份译文与注释。"""
    trans_candidates = []
    gloss_extra: list[list[str]] = []

    for k, v in sons.items():
        if not isinstance(v, dict):
            continue
        content = v.get("content", "")
        if not content:
            continue
        if k.startswith("译文及注释") or k == "译文" or k.startswith("译文一") or k.startswith("译文二"):
            tr, gl = parse_translation_and_gloss(content)
            # 评分：有译文且有注释优先，避免过短残缺
            score = (1000 if tr else 0) + (800 if gl else 0) + min(len(tr), 2500) + min(len(gl) * 20, 1000)
            if k == "译文及注释":
                score += 200
            trans_candidates.append((score, tr, gl))
        elif k in ("注释", "注解", "典故", "文言知识", "句解"):
            cleaned = clean_html_text(content)
            gl = parse_gloss_lines(cleaned)
            if k == "典故" and gl:
                gl = [[f"典故·{a}" if not a.startswith("典故") else a, b] for a, b in gl]
            gloss_extra.extend(gl)

    best_tr = ""
    best_gl: list[list[str]] = []
    if trans_candidates:
        trans_candidates.sort(key=lambda x: x[0], reverse=True)
        _, best_tr, best_gl = trans_candidates[0]
        if not best_gl:
            for _, _, gl in trans_candidates[1:]:
                if gl:
                    best_gl = gl
                    break
        if not best_tr:
            for _, tr, _ in trans_candidates[1:]:
                if tr:
                    best_tr = tr
                    break

    # 合并去重额外典故/注释
    seen_terms = {g[0] for g in best_gl}
    for term, expl in gloss_extra:
        if term not in seen_terms and len(best_gl) < 80:
            best_gl.append([term, expl])
            seen_terms.add(term)

    return best_tr, best_gl


def pick_best_bg_and_appreciation(sons: dict) -> str:
    """合并创作背景 + 最具代表性的一篇赏析（避免多篇雷同赏析堆叠）。"""
    bg_parts = []
    # 1. 创作背景 / 题解
    bg_text = ""
    for k in ("创作背景", "写作背景", "题解", "背景"):
        v = sons.get(k)
        if isinstance(v, dict) and v.get("content"):
            c = clean_html_text(v["content"])
            if len(c) > len(bg_text):
                bg_text = c
    if bg_text:
        bg_parts.append(f"【创作背景】\n{bg_text[:1800]}")

    # 2. 赏析 / 鉴赏 / 简析 / 评析（只取质量最高的一篇）
    app_candidates = []
    for k, v in sons.items():
        if not isinstance(v, dict) or not v.get("content"):
            continue
        if any(tag in k for tag in ("赏析", "鉴赏", "简析", "评析", "评解", "解析", "解读", "名家点评", "艺术特色", "点评", "简评")):
            c = clean_html_text(v["content"])
            if len(c) >= 40:
                pref = 0
                if k == "赏析":
                    pref = 300
                elif k == "鉴赏":
                    pref = 250
                elif k == "赏析一":
                    pref = 200
                elif k == "简析":
                    pref = 150
                # 偏好 250-1600 字精炼赏析
                len_score = min(len(c), 1600)
                app_candidates.append((pref + len_score, c))

    if app_candidates:
        app_candidates.sort(key=lambda x: x[0], reverse=True)
        app_text = app_candidates[0][1]
        if len(app_text) > 2200:
            cut = app_text.rfind("。", 0, 2200)
            app_text = app_text[: cut + 1] if cut > 800 else app_text[:2200] + "…"
        bg_parts.append(f"【作品赏析】\n{app_text}")

    return "\n\n".join(bg_parts).strip()


def classify_genre(title: str, dynasty_raw: str, body: str) -> str:
    base_title = normalize_title(title)
    head_cipai = title.split("·")[0].strip() if "·" in title else base_title
    head_cipai = re.sub(r"[（(].*?[)）]", "", head_cipai).strip()

    is_ci = (
        ("·" in title and (head_cipai in CIPAI_WORDS or len(head_cipai) <= 5))
        or (base_title in CIPAI_WORDS)
        or (dynasty_raw == "五代" and (head_cipai in CIPAI_WORDS or "·" in title))
    )
    if is_ci:
        return "宋词"

    if re.search(r"(?:赋|歌行|长恨歌|琵琶行|兵车行|燕歌行|白雪歌|茅屋为秋风所破歌|蜀道难|将进酒|梦游天姥|哀江南|阿房宫|赤壁赋|前赤壁|后赤壁|滕王阁序|春夜宴|陋室铭|岳阳楼记|醉翁亭记|小石潭记|师说|捕蛇者说|爱莲说|核舟记|送东阳马生序|卖炭翁|丽人行|古风|行路难|短歌行|歌|行|吟|引|序|记|铭|赋|辞|说|传|表|书|疏|策|论)$", base_title):
        # 区分诗中偶含“歌/行/吟/引”：如《咏鹅》《春江花月夜》仍归诗，长句赋/序/记/论归古赋与歌行
        if re.search(r"(?:赋|序|记|铭|说|传|表|书|疏|策|论|辞|歌行|长恨歌|琵琶行|兵车行|燕歌行|茅屋为秋风所破歌|蜀道难|将进酒|梦游天姥|卖炭翁|丽人行|行路难|白雪歌|正气歌|长歌行|燕山歌)$", base_title) or len(body) >= 220:
            return "古赋与歌行"

    if dynasty_raw == "唐代":
        return "唐诗"
    if dynasty_raw == "五代":
        return "宋词" if len(body) < 120 else "唐诗"
    return "宋诗"


def load_writer_bios() -> dict[str, str]:
    bios: dict[str, str] = {}
    for p in sorted(AOPAO_DIR.glob("writer*.json")):
        with p.open("r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except Exception:
                    continue
                name = str(obj.get("name") or "").strip()
                intro = clean_html_text(obj.get("simpleIntro") or "")
                if name and intro and name not in bios:
                    bios[name] = intro[:400]
    return bios


def load_aopao_poems() -> dict[tuple[str, str], dict]:
    extra: dict[tuple[str, str], dict] = {}
    for p in sorted(AOPAO_DIR.glob("guwen*.json")):
        with p.open("r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except Exception:
                    continue
                dyn = str(obj.get("dynasty") or "").strip()
                if dyn not in ("唐代", "宋代", "五代"):
                    continue
                author = str(obj.get("writer") or "").strip()
                title = str(obj.get("title") or "").strip()
                if not author or not title:
                    continue
                tr = clean_html_text(obj.get("translation") or "")
                rk = clean_html_text(obj.get("remark") or "")
                sx = clean_html_text(obj.get("shangxi") or "")
                if not (tr or rk or sx):
                    continue
                key = (author, normalize_title(title))
                if key not in extra:
                    extra[key] = {
                        "title": title,
                        "author": author,
                        "dynasty": dyn,
                        "content": clean_poem_body(obj.get("content") or ""),
                        "tr": tr,
                        "g": parse_gloss_lines(rk),
                        "bg": f"【作品赏析】\n{sx[:2000]}" if sx else "",
                    }
    return extra


def resolve_group(author: str, dynasty_raw: str) -> tuple[str, str]:
    if author in AUTHOR_TO_GROUP:
        return AUTHOR_TO_GROUP[author]
    if dynasty_raw == "五代":
        return ("wudai_misc", "五代")
    if dynasty_raw == "唐代":
        if author in EARLY_TANG_AUTHORS:
            return ("early_tang_misc", "唐")
        return ("mid_late_tang_misc", "唐")
    # 宋代未单列作者
    if author in SOUTH_SONG_AUTHORS:
        return ("south_song_misc", "南宋")
    if author in NORTH_SONG_AUTHORS:
        return ("north_song_misc", "北宋")
    return ("north_song_misc", "宋")


def main() -> None:
    print("Loading writer bios and aopao supplement...")
    bios = load_writer_bios()
    aopao = load_aopao_poems()
    print(f"  bios={len(bios)}, aopao_annotated_ts={len(aopao)}")

    print("Loading gushiwen.json.gz...")
    with gzip.open(GUSHIWEN_GZ, "rt", encoding="utf-8") as f:
        raw_list = json.load(f)

    # Deduplicate by (author, normalized_title), keep richest record
    records: dict[tuple[str, str], dict] = {}
    for d in raw_list:
        dyn = str(d.get("dynasty") or "").strip()
        if dyn not in ("唐代", "宋代", "五代"):
            continue
        sons = d.get("sons")
        if not isinstance(sons, dict) or not sons:
            continue
        author = str(d.get("author") or "").strip()
        title = str(d.get("title") or "").strip()
        if not author or not title or author in ("佚名", "无名氏", "未知"):
            continue
        body = clean_poem_body(d.get("content") or "")
        if not body or len(body) < 8:
            continue

        tr, gl = pick_best_translation_gloss(sons)
        bg = pick_best_bg_and_appreciation(sons)
        if not (tr or gl or bg):
            continue

        key = (author, normalize_title(title))
        richness = (100 if tr else 0) + (80 if gl else 0) + (60 if bg else 0) + min(len(tr) + len(bg), 3000) / 50
        prev = records.get(key)
        if prev is None or richness > prev["_rich"]:
            records[key] = {
                "title": title,
                "author": author,
                "dynasty": dyn,
                "t": body,
                "tr": tr,
                "g": gl,
                "bg": bg,
                "_rich": richness,
            }

    # Merge aopao supplements (fill missing poems OR enrich missing fields)
    added_from_aopao = 0
    for key, ao in aopao.items():
        if key not in records:
            if ao["content"] and len(ao["content"]) >= 8:
                records[key] = {
                    "title": ao["title"],
                    "author": ao["author"],
                    "dynasty": ao["dynasty"],
                    "t": ao["content"],
                    "tr": ao["tr"],
                    "g": ao["g"],
                    "bg": ao["bg"],
                    "_rich": 0,
                }
                added_from_aopao += 1
        else:
            rec = records[key]
            if not rec["tr"] and ao["tr"]:
                rec["tr"] = ao["tr"]
            if not rec["g"] and ao["g"]:
                rec["g"] = ao["g"]
            if not rec["bg"] and ao["bg"]:
                rec["bg"] = ao["bg"]

    print(f"Total unique annotated Tang/Wudai/Song works: {len(records)} (aopao added: {added_from_aopao})")

    # Build group metadata list including misc groups
    all_group_defs = []
    inserted_misc = set()
    for stage_key, stage_name, gid, gname, dyn_label, _names in GROUP_DEFS:
        all_group_defs.append((stage_key, stage_name, gid, gname, dyn_label))
        if gid == "weiyingwu":
            all_group_defs.append(("early_tang", "初唐与盛唐", "early_tang_misc", "初盛唐名家合集", "唐"))
            inserted_misc.add("early_tang_misc")
        elif gid == "luoyin":
            all_group_defs.append(("mid_late_tang", "中唐与晚唐", "mid_late_tang_misc", "中晚唐名家合集", "唐"))
            inserted_misc.add("mid_late_tang_misc")
        elif gid == "sunguangxian":
            all_group_defs.append(("wudai", "五代名家", "wudai_misc", "五代名家合集", "五代"))
            inserted_misc.add("wudai_misc")
        elif gid == "zhoubangyan":
            all_group_defs.append(("north_song", "北宋大家", "north_song_misc", "北宋名家合集", "北宋"))
            inserted_misc.add("north_song_misc")
        elif gid == "wentianxiang":
            all_group_defs.append(("south_song", "南宋大家", "south_song_misc", "南宋名家合集", "南宋"))
            inserted_misc.add("south_song_misc")

    grouped_works: dict[str, list[dict]] = defaultdict(list)
    for rec in records.values():
        gid, dyn_label = resolve_group(rec["author"], rec["dynasty"])
        rec["dyn_label"] = dyn_label
        rec["cat"] = classify_genre(rec["title"], rec["dynasty"], rec["t"])
        if not rec["bg"] and rec["author"] in bios:
            rec["bg"] = f"【作者简介】\n{bios[rec['author']]}"
        grouped_works[gid].append(rec)

    # Sort each group: genre order then richness desc then title
    cat_order = {"唐诗": 0, "宋诗": 1, "宋词": 2, "古赋与歌行": 3}
    for gid, lst in grouped_works.items():
        lst.sort(key=lambda r: (cat_order.get(r["cat"], 9), -r.get("_rich", 0), r["title"]))

    # Clear and write output files
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for old_f in DATA_DIR.glob("*.json"):
        old_f.unlink()

    curriculum = []
    lesson_map = {}
    meta_map = {}
    wid_counter = 1
    total_count = 0

    for _stage_key, stage_name, gid, gname, _dyn_label in all_group_defs:
        items = grouped_works.get(gid, [])
        if not items:
            continue

        by_cat: dict[str, list[dict]] = defaultdict(list)
        for it in items:
            by_cat[it["cat"]].append(it)

        categories = []
        chunk_obj = {}
        for cat in ("唐诗", "宋词", "宋诗", "古赋与歌行"):
            cat_items = by_cat.get(cat, [])
            if not cat_items:
                continue
            titles = []
            for idx_in_cat, it in enumerate(cat_items):
                wid = f"ts{wid_counter:05d}"
                wid_counter += 1
                uid = f"{gid}_{cat}_{idx_in_cat}"
                author_label = f"[{it['dyn_label']}] {it['author']}"
                titles.append(it["title"])
                lesson_map[uid] = wid
                meta_map[wid] = [author_label, 1]
                chunk_obj[wid] = {
                    "a": author_label,
                    "t": it["t"],
                    "tr": it["tr"],
                    "g": it["g"],
                    "bg": it["bg"],
                }
                total_count += 1
            categories.append({"type": cat, "label": cat, "items": titles})

        # Write shard JSON (compact to save space & maximize gzip/br efficiency)
        shard_path = DATA_DIR / f"{gid}.json"
        shard_path.write_text(json.dumps(chunk_obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

        curriculum.append({
            "id": gid,
            "stage": stage_name,
            "grade": gname,
            "categories": categories,
        })

    # Write index.json
    index_payload = {
        "curriculum": curriculum,
        "coastal": [],
        "lessonMap": lesson_map,
        "meta": meta_map,
    }
    (DATA_DIR / "index.json").write_text(
        json.dumps(index_payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    # Check shard sizes
    sizes = sorted(((p.stat().st_size, p.name) for p in DATA_DIR.glob("*.json")), reverse=True)
    total_mb = sum(s for s, _ in sizes) / (1024 * 1024)
    print(f"Wrote {len(curriculum)} groups, {total_count} works, total raw JSON = {total_mb:.2f} MB")
    print("Top 5 largest shards:")
    for s, name in sizes[:5]:
        print(f"  {s / 1024 / 1024:.2f} MB  {name}")

    # Write meta.json
    today = datetime.now().strftime("%Y-%m-%d")
    pack_meta = {
        "title": "唐诗宋词全鉴",
        "category": "人文与语文",
        "tags": ["唐诗", "宋词", "古典文学", "译注", "典故"],
        "summary": f"按初盛唐、中晚唐、五代、北宋、南宋大家人物分编，精选 {total_count:,} 首/篇带白话译文、字词注释典故与创作背景赏析的诗词歌赋。",
        "type": "app",
        "engine": "corpus",
        "dataBase": "./data",
        "corpus": {
            "format": "curriculum-sharded",
            "autoPreload": False,
            "wrapTitleBookMarks": True,
            "allGroupsLabel": "全部唐宋大家",
            "unitLabel": "首/篇",
            "searchPlaceholder": "搜索诗题、作者、诗句、译文或典故…",
            "authorFallback": "佚名",
            "categories": [
                ["ALL", "全部体裁"],
                ["唐诗", "唐诗"],
                ["宋词", "宋词"],
                ["宋诗", "宋诗"],
                ["古赋与歌行", "古赋与歌行"],
            ],
            "classicalCategories": ["唐诗", "宋词", "宋诗", "古赋与歌行"],
            "centerPoetryCategories": ["唐诗", "宋词", "宋诗"],
            "sections": {
                "paneTitle": "译文、注释典故与赏析",
                "translation": "白话译文",
                "gloss": "字词注释与典故",
                "glossModern": "字词注释与典故",
                "background": "赏析与创作背景",
                "empty": "本篇暂未收录附加解析。",
            },
        },
        "stats": f"{total_count:,} 首/篇",
        "updated": today,
        "pinned": True,
        "order": 2,
    }
    (OUT_DIR / "meta.json").write_text(json.dumps(pack_meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_DIR / 'meta.json'}")


if __name__ == "__main__":
    main()
