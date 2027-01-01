"""《中国近现代史纲要》十章分组与篇目归类。"""

import re


TOP_CATEGORIES = [
    ["ALL", "全部篇目"],
    ["综述要点", "综述要点"],
    ["详细讲述", "详细讲述"],
    ["文献与大事记", "文献与大事记"],
]
OVERVIEW_LABEL = "一、综述要点（本章总纲）"
DOCS_LABEL = "三、文献与大事记"


def _groups(*topics):
    return [
        ("综述要点", OVERVIEW_LABEL),
        *(("详细讲述", f"二、详细讲述 · {topic}") for topic in topics),
        ("文献与大事记", DOCS_LABEL),
    ]


CHAPTER_GROUP_ORDER = {
    "ch01": _groups(
        "两次鸦片战争与半殖民地开端（1839—1860）",
        "边疆危机、甲午与瓜分狂潮（1874—1901）",
        "经济结构剧变与民族意识觉醒（1840—1905）",
        "制度反思与清末新政（1901—1911）",
    ),
    "ch02": _groups(
        "农民阶级：太平天国运动与纲领（1851—1864）",
        "地主阶级：洋务运动与“中体西用”（1861—1895）",
        "资产阶级改良派：早期维新与戊戌变法（1870—1898）",
        "专题对比：三大探索的贡献与局限",
    ),
    "ch03": _groups(
        "思想宣传与组织筹备（1894—1911初）",
        "武昌起义与共和创立（1911—1912）",
        "捍卫共和与旧民主主义终结（1913—1918）",
    ),
    "ch04": _groups(
        "新文化、五四与马克思主义传播（1915—1921）",
        "建党初期与工农运动初潮（1921—1923）",
        "国共合作、北伐战争与大革命曲折（1924—1927）",
    ),
    "ch05": _groups(
        "武装起义与农村包围城市道路开辟（1927—1930）",
        "苏区建设与反“围剿”斗争（1930—1934）",
        "红军长征、遵义会议与西安事变（1934—1936）",
    ),
    "ch06": _groups(
        "局部抗战与全民族抗战形成（1931—1937）",
        "战略防御与相持：正面与敌后战场（1937—1940）",
        "艰苦相持、延安整风与党的七大（1941—1945春）",
        "战略反攻与抗战伟大胜利（1945）",
    ),
    "ch07": _groups(
        "争取和平民主与解放战争爆发（1945—1946）",
        "战略防御到反攻与第二条战线（1946—1948夏）",
        "三大战役、渡江战役与新中国筹建（1948秋—1949）",
    ),
    "ch08": _groups(
        "政权巩固、抗美援朝与社会主义改造（1949—1956）",
        "全面建设社会主义与“两弹一星”奠基（1956—1965）",
        "曲折探索时期与重大外交科技突破（1966—1976）",
    ),
    "ch09": _groups(
        "伟大转折与改革开放起步（1977—1984）",
        "体制突破、南方谈话与市场经济确立（1985—1996）",
        "港澳回归、入世与跨世纪发展（1997—2002）",
        "科学发展观与全面建设小康新阶段（2003—2012）",
    ),
    "ch10": _groups(
        "十八大以来历史性变革与脱贫攻坚（2012—2020）",
        "建党百年、二十大与中国式现代化（2021—2023）",
        "进一步全面深化改革与“十五五”谋划（2024—2026）",
    ),
}


def date_key(title: str, author: str) -> tuple[int, int, int]:
    # 优先使用署名栏的事件日期，而不是标题中提及的年份（如申办冬奥会）。
    decade = re.match(r"(\d+)世纪(\d+)年代", author)
    if decade:
        return (int(decade[1]) - 1) * 100 + int(decade[2]), 0, 0
    match = re.match(r"(\d{4})(?:年(\d+)月(?:(\d+)日)?)?", author)
    if match:
        return int(match[1]), int(match[2] or 0), int(match[3] or 0)
    year = re.search(r"（(\d{4})）$", title) or re.search(r"(\d{4})", title)
    return int(year[1]) if year else 9999, 0, 0


def classify_history_item(ch_id: str, title: str, author: str = "", body: str = "") -> tuple[str, str]:
    groups = CHAPTER_GROUP_ORDER[ch_id]
    if "本章综述与要点" in title or "本章综述要点" in title:
        return groups[0]
    if "文献：" in title or title.startswith(("党史大事记：", "新中国大事记：")):
        return groups[-1]

    if ch_id == "ch01":
        if "清末新政" in title:
            return groups[4]
        if title.startswith(("晚清经济", "林则徐", "严复")):
            return groups[3]
        if title.startswith(("边疆危机", "甲午", "义和团")):
            return groups[2]
        return groups[1]
    if ch_id == "ch02":
        if "三大社会力量" in title:
            return groups[4]
        if "维新" in title:
            return groups[3]
        return groups[2] if "洋务" in title else groups[1]
    if ch_id == "ch03":
        if title.startswith(("袁世凯", "北洋军阀")):
            return groups[3]
        return groups[2] if title.startswith(("武昌起义", "中华民国")) else groups[1]

    # 跨期综述按主题而非首年归类；科技、外交突破专题延伸到1972年。
    if ch_id == "ch08" and "两弹一星" in title:
        return groups[3]
    if ch_id == "ch09" and title.startswith("家庭联产承包责任制"):
        return groups[1]
    if ch_id == "ch09" and title.startswith("香港回归与澳门回归"):
        return groups[3]
    if ch_id == "ch10" and title.startswith("脱贫攻坚战全面胜利与"):
        return groups[1]

    year, _, _ = date_key(title, author)
    if year == 9999:
        raise ValueError(f"{ch_id} 缺少事件年份：{title}")
    if ch_id == "ch04":
        if year < 1921:
            return groups[1]
        return groups[2] if year < 1924 else groups[3]
    if ch_id == "ch05":
        if year < 1930 or title.startswith(("《星星之火", "中原大战", "中共六届三中全会")):
            return groups[1]
        if year > 1934 or title.startswith(("中央红军长征", "湘江", "通道", "黎平", "猴场")):
            return groups[3]
        return groups[2]
    if ch_id == "ch06":
        # 以国共合作宣言发表为界，七大闭幕和七届一中全会同属整风、七大专题。
        if year < 1937 or (year == 1937 and not title.startswith(
            ("新四军成立", "王明回国", "南京大屠杀", "平型关", "《上海太原")
        )):
            return groups[1]
        if year <= 1940:
            return groups[2]
        return groups[4] if year == 1945 and title.startswith(("日本", "《抗日战争胜利")) else groups[3]
    if ch_id == "ch07":
        if year < 1946 or title.startswith(("中共中央发布", "全面内战爆发", "国共达成", "政治协商会议")):
            return groups[1]
        if year > 1948 or title.startswith(("辽沈", "济南", "淮海", "平津", "九月", "《将革命")):
            return groups[3]
        return groups[2]
    if ch_id == "ch08":
        if year < 1956 or (year == 1956 and not title.startswith(("《论十大关系》", "中共八"))):
            return groups[1]
        return groups[3] if year >= 1966 else groups[2]
    if ch_id == "ch09":
        if year <= 1984:
            return groups[1]
        if year <= 1996:
            return groups[2]
        return groups[3] if year <= 2002 else groups[4]
    if year <= 2020:
        return groups[1]
    return groups[2] if year <= 2023 else groups[3]
