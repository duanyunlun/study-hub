#!/usr/bin/env python3
"""构建《中国近现代史纲要（1840—今）》语料知识包：lib/modern-chinese-history/data/。

严格依据中央马克思主义理论研究和建设工程重点教材《中国近现代史纲要》（2023年版）、
《中国共产党简史》及党的三个历史决议的权威史观与分期体系编纂，不含非权威叙事或应试口语。

数据源（需预先下载至 /tmp/study_hub_etl/history/）：
- historyData.js（Losecloud/Modern-and-Contemporary-Chinese-History，经严格筛选与去应试化清洗）
- politics.md（novpath/Ideological-and-Political-Theory 中 2023 版《中国近现代史纲要》十章知识点）
"""

from __future__ import annotations

import json
import re
import subprocess
from collections import defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "lib" / "modern-chinese-history"
DATA_DIR = OUT_DIR / "data"
HISTORY_JS = Path("/tmp/study_hub_etl/history/historyData.js")
POLITICS_MD = Path("/tmp/study_hub_etl/history/politics.md")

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
    "ch04": "中国共产党成立和中国革命新局面（1915—1927）",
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

# 过滤非中国近现代史本体条目与应试综合条目
SKIP_PREFIXES = ("思法·", "时政·", "新思想综合")
SKIP_TITLES = {
    "第二次工业革命（电气时代与垄断资本主义）",
    "第一次世界大战（帝国主义重新瓜分世界之战）",
    "第三次科技革命（信息与原子能时代）",
    "第四次工业革命（数字化与智能化时代）",
    "第二次世界大战（世界反法西斯战争）",
}

TRACK_TO_CAT = {
    "meeting": "关键会议与政治路线",
    "armed": "武装斗争与重要战役",
    "works": "重要文献与理论纲领",
    "event": "重大事件与社会变迁",
}

EXAM_CLEAN_PATTERNS = [
    (re.compile(r"（?(?:高频考点|核心考点|易错点|命题点|必背|选择题陷阱|真题常考|考点提示)[：:）)]?"), ""),
    (re.compile(r"教训与考点[：:]"), "历史启示："),
    (re.compile(r"考点[：:]"), "要点："),
    (re.compile(r"【?(?:记忆口诀|速记|刷题提示|答题模板).*"), ""),
]

# 补全晚清旧民主主义革命与新时期关键权威专题（确保从鸦片战争起脉络完整无断层）
CURATED_SUPPLEMENTS: list[dict] = [
    {
        "ch": "ch01",
        "cat": "武装斗争与重要战役",
        "date": "1839年6月—1842年8月",
        "title": "虎门销烟、第一次鸦片战争与《南京条约》",
        "t": (
            "19世纪上半叶，英国资产阶级为打开中国市场、扭转贸易逆差，向中国大肆走私鸦片，严重摧残中国人民身心健康并导致白银大量外流。1839年6月，钦差大臣林则徐在广东虎门海滩当众销毁收缴的鸦片237万多斤，沉重打击了英国侵略者的嚣张气焰，成为近代中国人民反侵略斗争的光辉起点。\n\n"
            "1840年6月，英国政府以此为借口发动侵华的第一次鸦片战争。清朝统治集团腐败无能、战和不定，虽然关天培、陈化成、葛云飞等爱国官兵英勇奋战、壮烈殉国，战争仍以清政府失败告终。\n\n"
            "1842年8月，清政府被迫签订中国近代史上第一个不平等条约——中英《南京条约》，规定割让香港岛、赔款2100万银元、开放广州、厦门、福州、宁波、上海五处通商口岸以及协定关税。此后又陆续强迫签订中英《虎门条约》（1843）、中美《望厦条约》和中法《黄埔条约》（1844），列强攫取领事裁判权、片面最惠国待遇、租界等特权。"
        ),
        "tr": "鸦片战争是中国近代史的开端。中国开始由独立的封建社会逐步沦为半殖民地半封建社会，中国人民开始肩负起反对帝国主义和反对封建主义、争取民族独立与人民解放以及实现国家繁荣富强与人民共同富裕的两大历史任务。",
        "g": [
            ["虎门销烟", "1839年林则徐在广东虎门销毁英美鸦片，显示了中华民族反抗外来侵略的坚强意志。"],
            ["《南京条约》", "1842年中英签订，是中国近代史上第一个不平等条约，严重破坏中国领土与关税主权。"],
            ["半殖民地半封建社会", "近代中国的基本国情：形式上保留独立政府但主权受损，封建经济解体但仍占重要地位并产生资本主义成分。"],
            ["两大历史任务", "一是争取民族独立和人民解放；二是实现国家繁荣富强和人民共同富裕。"],
        ],
        "bg": "依据《中国近现代史纲要》（2023年版）第一章：鸦片战争后，帝国主义和中华民族的矛盾、封建主义和人民大众的矛盾成为近代中国社会的主要矛盾，而帝国主义和中华民族的矛盾是最主要的矛盾。",
    },
    {
        "ch": "ch01",
        "cat": "武装斗争与重要战役",
        "date": "1856年—1860年",
        "title": "第二次鸦片战争、火烧圆明园与《天津》《北京条约》",
        "t": (
            "1856年至1860年，英法联军为进一步扩大侵华权益，发动第二次鸦片战争，俄、美趁火打劫。1858年，清政府被迫与俄、美、英、法四国签订《天津条约》，允许外国公使进驻北京、增开通商口岸十处、外国军舰与商船可在长江各口岸自由航行。\n\n"
            "1860年，英法联军攻占北京，洗劫并纵火焚毁历时百余年建成的皇家园林圆明园，这是人类文明史上的惨痛浩劫。同年10月，清政府被迫签订中英、中法《北京条约》，增开天津为商埠、割让九龙司地方一区予英国。沙俄则通过《瑷珲条约》（1858）、中俄《北京条约》（1860）及后续勘界条约，共割占中国东北和西北领土150多万平方公里。"
        ),
        "tr": "第二次鸦片战争使中国丧失更多领土与主权，外国侵略势力由东南沿海深入内地和长江流域，中国社会半殖民地半封建化程度进一步加深。",
        "g": [
            ["《天津条约》", "1858年签订，进一步打开中国内河航运与通商门户。"],
            ["《北京条约》", "1860年签订，承认《天津条约》继续有效并割让九龙司地方一区。"],
            ["圆明园劫难", "1860年10月英法联军劫掠焚毁圆明园，成为列强践踏中华文明的历史铁证。"],
            ["《瑷珲条约》", "1858年沙俄逼签，割占黑龙江以北、外兴安岭以南60多万平方公里领土。"],
        ],
        "bg": "这一时期清政府设立总理各国事务衙门，中外反动势力开始出现勾结趋势，同时刺激了清廷内部洋务派的兴起。",
    },
    {
        "ch": "ch01",
        "cat": "武装斗争与重要战役",
        "date": "19世纪70年代—1885年",
        "title": "边疆危机、左宗棠收复新疆与中法战争",
        "t": (
            "19世纪70至80年代，列强掀起蚕食中国边疆的危机。西北方面，阿古柏在英俄支持下侵占新疆大部，沙俄强占伊犁。左宗棠力主“海防”“塞防”并重，率清军制定“缓进急战”方略，于1876—1878年成功收复除伊犁外的新疆全境；经外交谈判（1881年《改订条约》）收回伊犁大部分地区。1884年清政府设立新疆行省。\n\n"
            "西南方面，1883—1885年法国发动侵略越南并进犯中国的中法战争。1885年3月，年近七十的老将冯子材率部在广西镇南关（今友谊关）英勇反击，取得镇南关大捷，沉重打击法军。但腐败的清政府却在军事有利形势下妥协退让，与法国签订《中法新约》，使法国势力伸入中国西南门户。1885年清政府正式设立台湾行省。"
        ),
        "tr": "边疆危机集中反映了19世纪后期资本—帝国主义对中国的全面侵略态势，而收复新疆与镇南关大捷证明了中国人民捍卫领土完整的英勇决心；但清廷的腐败妥协导致“不败而败”。",
        "g": [
            ["左宗棠收复新疆", "1876—1878年平定阿古柏叛乱，维护了中国西北边疆领土完整，1884年新疆建省。"],
            ["镇南关大捷", "1885年冯子材率清军重创法军，是近代反侵略战争中的重大胜利。"],
        ],
        "bg": "台湾建省与新疆建省加强了边疆与中央的行政联系，但在列强环伺与封建统治衰朽之下，中国即将迎来更深重的民族危机。",
    },
    {
        "ch": "ch01",
        "cat": "武装斗争与重要战役",
        "date": "1894年—1895年",
        "title": "甲午中日战争与黄海海战",
        "t": (
            "1894年（农历甲午年），日本在西方列强默许下蓄意挑起侵华战争。在丰岛海战、平壤战役、黄海海战、辽东战役与威海卫战役中，邓世昌、丁汝昌、左宝贵等大批爱国官兵浴血抗战，北洋水师“致远”舰管带邓世昌率舰壮烈殉国。但由于清廷最高层避战求和、指挥失当以及制度性腐败，北洋舰队全军覆没。\n\n"
            "1895年4月，清政府被迫与日本签订《马关条约》，割让辽东半岛、台湾全岛及所有附属各岛屿、澎湖列岛，赔偿军费白银2亿两，允许日本在中国通商口岸开设工厂。台湾人民和义军在丘逢甲、刘永福等人领导下展开了可歌可泣的反割台武装斗争。"
        ),
        "tr": "甲午战争标志着洋务运动“自强”“求富”的破产，帝国主义随即掀起瓜分中国的狂潮，中华民族陷入空前深重的亡国灭种危机，同时也彻底激醒了民族意识。",
        "g": [
            ["黄海海战", "1894年9月中日海军主力决战，致远舰管带邓世昌以身殉国。"],
            ["反割台斗争", "1895年台湾军民抗击日军侵占长达五个月，彰显强烈的民族气节。"],
            ["资本输出", "《马关条约》允许列强在华设厂，标志着列强对华经济侵略由商品输出转向资本输出为主。"],
        ],
        "bg": "甲午战败促使严复喊出“救亡”口号，孙中山喊出“振兴中华”，康有为、梁启超发起维新变法，中国人民的民族觉醒进入了全新阶段。",
    },
    {
        "ch": "ch01",
        "cat": "武装斗争与重要战役",
        "date": "1899年—1900年",
        "title": "义和团运动与八国联军侵华",
        "t": (
            "甲午战后，帝国主义掀起瓜分中国的狂潮，外国教会与侵略势力深入华北城乡，激起广大农民与手工业者的强烈反抗。1899年起，义和团运动在山东、直隶等地迅猛发展，高举“扶清灭洋”旗帜，在廊坊、杨村等地英勇阻击八国联军。\n\n"
            "1900年6月，英、美、俄、法、德、意、日、奥八国联军发动侵华战争，8月攻陷北京，大肆屠杀、抢掠。清廷慈禧太后挟光绪帝仓皇西逃，并转而下令镇压义和团。1901年9月，清政府签订空前丧权辱国的《辛丑条约》，赔款白银4.5亿两（本息合计9.8亿两），划定东交民巷为使馆界、拆毁大沽炮台、允许外国驻军北京至山海关铁路沿线，并永远禁止中国人民成立或加入反帝组织。"
        ),
        "tr": "义和团运动沉重打击了帝国主义，粉碎了列强瓜分中国的迷梦（如瓦德西所叹“无论欧美日本各国，皆无此脑力与兵力，可以统治此天下生灵四分之一”）。《辛丑条约》的签订标志着中国完全沦为半殖民地半封建社会，清政府彻底沦为“洋人的朝廷”。",
        "g": [
            ["粉碎瓜分迷梦", "义和团等人民群众的反侵略斗争是阻止中国被列强直接瓜分的最根本原因。"],
            ["《辛丑条约》", "1901年签订，是中国近代史上赔款数目最庞大、主权丧失最严重的不平等条约。"],
            ["“扶清灭洋”", "体现了义和团反帝爱国的正义性，也反映出小生产者的历史局限性（笼统排外、轻信清廷）。"],
        ],
        "bg": "《辛丑条约》后，挽救民族危亡与推翻清朝封建专制统治紧密结合，民主革命浪潮迅速高涨。",
    },
    {
        "ch": "ch08",
        "cat": "重大事件与社会变迁",
        "date": "1964年—1971年",
        "title": "“两弹一星”突破与恢复联合国合法席位",
        "t": (
            "在自力更生、发愤图强方针指引下，中国科技与国防事业取得历史性突破：1964年10月16日，我国第一颗原子弹爆炸成功；1966年10月，导弹核武器试验成功；1967年6月17日，第一颗氢弹爆炸成功；1970年4月24日，第一颗人造地球卫星“东方红一号”发射成功。“两弹一星”伟大事业打破了帝国主义的核垄断与核讹诈，大幅提升了我国的国际地位与国防实力。\n\n"
            "外交战线亦迎来历史性胜利：在广大发展中国家和友好国家支持下，1971年10月25日，第26届联合国大会以压倒性多数通过第2758号决议，恢复中华人民共和国在联合国的一切合法权利。1972年中美发表《联合公报》、中日实现邦交正常化。"
        ),
        "tr": "社会主义建设探索时期虽然经历曲折，但我国建立了独立的比较完整的工业体系和国民经济体系，国防尖端科技与重大外交突破为后来改革开放奠定了坚实的安全屏障与国际环境。",
        "g": [
            ["“两弹一星”精神", "热爱祖国、无私奉献，自力更生、艰苦奋斗，大力协同、勇于登攀。"],
            ["联大第2758号决议", "1971年10月25日通过，彻底解决了中国在联合国的代表权问题，体现了国际社会坚持一个中国原则的大势。"],
        ],
        "bg": "党史评价指出：改革开放前的社会主义建设与改革开放后的建设，是两个相互联系又有重大区别的历史时期，本质上都是党领导人民进行社会主义建设的实践探索，决不能用后一个时期否定前一个时期，也不能用前一个时期否定后一个时期。",
    },
    {
        "ch": "ch09",
        "cat": "重大事件与社会变迁",
        "date": "1979年—1984年",
        "title": "家庭联产承包责任制与深圳等经济特区设立",
        "t": (
            "十一届三中全会后，改革开放首先在农村取得突破。安徽凤阳小岗村农民率先实行“包干到户”，在党中央肯定与引导下，以家庭联产承包为主的责任制在全国普遍推开，极大调动了亿万农民的积极性，农业生产与农村经济迅速跃升。\n\n"
            "对外开放同步迈出关键步伐。1979年7月，党中央、国务院批准广东、福建两省在对外经济活动中实行“特殊政策、灵活措施”；1980年8月，正式设立深圳、珠海、汕头、厦门四个经济特区，成为对外开放的“窗口”和体制改革的“试验田”。深圳以敢闯敢试的“拓荒牛”精神创造了举世瞩目的“深圳速度”。1984年，进一步开放14个沿海港口城市。"
        ),
        "tr": "从农村改革到兴办经济特区，再到城市经济体制改革全面展开，我国逐步形成“经济特区—沿海开放城市—沿海经济开放区—内地”全方位、多层次、宽领域的对外开放格局。",
        "g": [
            ["家庭联产承包责任制", "在坚持土地公有制前提下实行统分结合的双层经营体制，解放了农村生产力。"],
            ["经济特区", "1980年设立深圳、珠海、汕头、厦门特区，率先探索社会主义市场经济与高水平对外开放。"],
        ],
        "bg": "这一伟大实践印证了改革是中国的第二次革命，是社会主义制度的自我完善和发展。",
    },
    {
        "ch": "ch09",
        "cat": "重大事件与社会变迁",
        "date": "1997年7月1日 / 1999年12月20日",
        "title": "香港回归与澳门回归祖国",
        "t": (
            "按照邓小平提出的“一个国家，两种制度”伟大构想，中国政府通过外交谈判，先后于1984年同英国签署《中英联合声明》、1987年同葡萄牙签署《中葡联合声明》，妥善解决历史遗留问题。\n\n"
            "1997年7月1日，中国政府恢复对香港行使主权，中华人民共和国香港特别行政区正式成立；1999年12月20日，中国政府恢复对澳门行使主权，中华人民共和国澳门特别行政区正式成立。“一国两制”、“港人治港”、“澳人治澳”、高度自治方针得以成功实践。"
        ),
        "tr": "香港、澳门回归祖国，洗雪了中华民族百年耻辱，标志着祖国统一大业迈出历史性步伐，也为国际社会和平解决国家间历史遗留问题提供了典范。",
        "g": [
            ["“一国两制”", "坚持一个中国前提下，大陆实行社会主义制度，港澳台保留原有资本主义制度长期不变。"],
        ],
        "bg": "实践证明，“一国两制”是解决历史遗留的香港、澳门问题的最佳方案，也是香港、澳门回归后保持长期繁荣稳定的最佳制度。",
    },
    {
        "ch": "ch10",
        "cat": "重大事件与社会变迁",
        "date": "2012年—2021年",
        "title": "脱贫攻坚战全面胜利与全面建成小康社会",
        "t": (
            "党的十八大以来，党中央把脱贫攻坚摆在治国理政的突出位置，提出“精准扶贫、精准脱贫”基本方略，实施建档立卡、东西部协作、驻村第一书记等超常规举措，组织实施了人类历史上规模空前、力度最大、惠及人口最多的脱贫攻坚战。\n\n"
            "2021年2月25日，全国脱贫攻坚总结表彰大会庄严宣告：现行标准下9899万农村贫困人口全部脱贫，832个贫困县全部摘帽，12.8万个贫困村全部出列，区域性整体贫困得到解决，提前10年实现《联合国2030年可持续发展议程》减贫目标。同年7月1日，庆祝中国共产党成立100周年大会宣告我国实现了第一个百年奋斗目标——在中华大地上全面建成了小康社会。"
        ),
        "tr": "脱贫攻坚战全面胜利与全面建成小康社会，历史性地解决了绝对贫困问题，是中华民族发展史和人类减贫史上的伟大奇迹，为全面建设社会主义现代化国家奠定了坚实基础。",
        "g": [
            ["精准扶贫", "六个精准（扶持对象、项目安排、资金使用、措施到户、因村派人、脱贫成效精准）与五个一批。"],
            ["第一个百年奋斗目标", "在中国共产党成立100周年时全面建成小康社会，迈向第二个百年奋斗目标新征程。"],
        ],
        "bg": "这一历史性成就充分彰显了中国共产党领导和我国社会主义制度集中力量办大事的显著优势，践行了“以人民为中心”的根本立场。",
    },
]


def clean_exam_text(text: str) -> str:
    s = str(text or "").strip()
    # 规范书名号内嵌单书名号：《<共产党人>发刊词》 -> 《〈共产党人〉发刊词》
    s = re.sub(r"《<([^>]+)>", r"《〈\1〉", s)
    # 替换 <br /> 为换行，清除行内 HTML 标签
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</?(?:u|b|i|strong|em|span|font|sup|sub|p|div)[^>]*>", "", s, flags=re.I)
    # 去除 == 高亮标记与备考口语括号
    s = s.replace("==", "")
    s = re.sub(r"[（(][^（）()]*(?:不要套到|有点激进|注意区分|高频考点|易错|必背|考题|选择题|陷阱|背诵|记住|考研)[^（）()]*[）)]", "", s)
    s = re.sub(r"[（(]注意[：:][^（）()]*[）)]", "", s)
    for pat, rep in EXAM_CLEAN_PATTERNS:
        s = pat.sub(rep, s)
    # 清理行首杂乱编号或星号
    cleaned_lines = []
    for raw_ln in s.split("\n"):
        ln = raw_ln.strip()
        if not ln:
            if cleaned_lines and cleaned_lines[-1] != "":
                cleaned_lines.append("")
            continue
        # 跳过纯 markdown 表格分隔行
        if re.match(r"^\|?[\s:\-|]+\|?$", ln) and ("-" in ln or "|" in ln):
            continue
        # 拆分 markdown 表格行
        if "|" in ln:
            cells = [c.strip() for c in ln.strip("|").split("|") if c.strip()]
            ln = "：".join(cells) if len(cells) == 2 else "；".join(cells)
        ln = re.sub(r"^(?:[\*\-•]\s+|\d{1,3}[a-zA-Z]\.\s*)", "", ln).strip()
        if ln:
            cleaned_lines.append(ln)
    s = "\n".join(cleaned_lines)
    s = re.sub(r"\n{3,}", "\n\n", s)
    s = s.replace("\ufffd", "")
    return s.strip()


def load_history_events() -> list[dict]:
    js_path = str(HISTORY_JS)
    out = subprocess.check_output(
        [
            "node",
            "-e",
            f"const fs=require('fs');const window={{}};eval(fs.readFileSync({json.dumps(js_path)},'utf8'));console.log(JSON.stringify(window.HISTORY_DATA));",
        ],
        text=True,
    )
    data = json.loads(out)
    return data.get("events", [])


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
        if not cur_ch or not line:
            continue
        # 跳过纯排版符或无实质短行
        if line in ("---", "***"):
            continue
        sections[cur_ch].append(line)
    return sections


def map_event_to_chapter(e: dict) -> str | None:
    title = str(e.get("title") or "").strip()
    pid = e.get("periodId")
    year = float(e.get("year") or 0)
    cat = e.get("category") or ""

    # 严格剔除非中国近现代史主体的条目
    if pid == 0 or cat == "marxism":
        return None
    if title.startswith(SKIP_PREFIXES) or title in SKIP_TITLES:
        return None
    if year and year < 1840:
        return None
    if "苏共" in title or "苏联" in title or "俄共" in title or "联共" in title:
        return None
    if "东京审判" in title or "旧金山会议" in title or "开罗会议" in title or "波茨坦公告" in title or "德黑兰会议" in title or "雅尔塔会议" in title:
        return "ch06"

    if pid == 1:
        if any(k in title for k in ("太平天国", "洋务运动", "戊戌", "维新", "盛世危言")):
            return "ch02"
        if any(k in title for k in ("辛亥", "同盟会", "武昌", "中华民国", "捍卫共和", "章炳麟", "邹容", "兴中会")):
            return "ch03"
        return "ch01"
    if pid == 2:
        return "ch04"
    if pid == 3:
        return "ch05"
    if pid == 4:
        return "ch06"
    if pid == 5:
        return "ch07"
    if pid == 6:
        return "ch08"
    if pid == 7:
        if any(k in title for k in ("十八大", "十八届", "十九大", "二十大", "二十届", "建党百年", "第三个历史决议", "“十三五”", "“十四五”", "“十五五”", "政治文化与政治制度", "社会建设与生态文明")):
            return "ch10"
        return "ch09"
    return None


def main() -> None:
    print("Loading historyData.js and politics.md...")
    raw_events = load_history_events()
    ch_notes = parse_politics_chapters()

    grouped: dict[str, list[dict]] = defaultdict(list)

    # 1. 每章顶部添加《本章权威综述与知识要点》导言
    for _pk, _pname, cid, _cname in CHAPTERS:
        notes_lines = ch_notes.get(cid, [])
        # 提取要点正文（去除 Markdown 粗体符号，使阅读端干净如书）
        clean_lines = []
        glosses: list[list[str]] = []
        for ln in notes_lines:
            plain = re.sub(r"\*\*(.*?)\*\*", r"\1", ln).strip()
            plain = re.sub(r"^\d+[\.、]\s*", "", plain)
            plain = clean_exam_text(plain)
            if not plain or len(plain) < 4:
                continue
            clean_lines.append(plain)
            # 从带“是/指/标志着”的关键句提取词条
            m_kw = re.match(r"^([^，。；：:]{2,18})(?:是|指的是|标志着|提出)[：:]?\s*(.{8,120}[。！]?)", plain)
            if m_kw and len(glosses) < 20:
                glosses.append([m_kw.group(1).strip("“”\"《》 "), plain[:160]])
        body_text = "\n".join(clean_lines[:50])
        if body_text:
            grouped[cid].append({
                "sortYear": -1,
                "cat": "重大事件与社会变迁",
                "title": f"{CHAPTER_FULL_NAMES[cid]} · 本章综述与要点",
                "a": "统编教材《中国近现代史纲要》（2023年版）",
                "t": body_text,
                "tr": f"本章系统梳理{CHAPTER_FULL_NAMES[cid]}的历史背景、主要矛盾演进与核心历史结论，作为各专题条目的总纲。",
                "g": glosses,
                "bg": "依据中央马克思主义理论研究和建设工程重点教材《中国近现代史纲要》（2023年版）整理，坚持唯物史观与正确党史观。",
            })

    # 2. 加入策划补全的晚清/建国/改开/新时代关键专题
    for sup in CURATED_SUPPLEMENTS:
        yr_m = re.search(r"(\d{4})", sup["date"])
        sy = int(yr_m.group(1)) if yr_m else 1900
        grouped[sup["ch"]].append({
            "sortYear": sy,
            "cat": sup["cat"],
            "title": sup["title"],
            "a": f"{sup['date']} · {CHAPTER_FULL_NAMES[sup['ch']].split('（')[0]}",
            "t": sup["t"],
            "tr": sup["tr"],
            "g": sup["g"],
            "bg": sup["bg"],
        })

    # 3. 整合清洗后的 historyData.js 条目
    seen_titles = {it["title"] for lst in grouped.values() for it in lst}
    kept = 0
    for e in raw_events:
        cid = map_event_to_chapter(e)
        if not cid:
            continue
        title = clean_exam_text(e.get("title") or "")
        # 跳过已有高度重合的补全标题
        if not title or title in seen_titles:
            continue
        if title == "鸦片战争与社会性质转变":
            # 保留补充信息合并到更全条目，或作为“社会性质与主要矛盾”补录
            title = "鸦片战争后社会性质转变与两大历史任务"
        seen_titles.add(title)

        date_str = str(e.get("dateStr") or "").strip()
        subtitle = clean_exam_text(e.get("subtitle") or "")
        items = e.get("items") or []
        paragraphs = []
        glosses: list[list[str]] = []
        for it in items:
            txt = clean_exam_text(it.get("text") or "")
            if not txt:
                continue
            paragraphs.append(txt)
            for hl in (it.get("highlights") or []):
                hl_c = clean_exam_text(hl).strip("《》“”\" ")
                if 2 <= len(hl_c) <= 22 and all(g[0] != hl_c for g in glosses):
                    glosses.append([hl_c, txt[:180]])

        if not paragraphs:
            continue
        # 去除开头（1）（2）等题纲标号替换为流畅段落
        clean_paras = [re.sub(r"^[（(]\d+[)）]\s*", "", p).strip() for p in paragraphs]
        summary = clean_exam_text(e.get("examSummary") or subtitle)
        if not summary:
            summary = clean_paras[0][:180]
        tags = [clean_exam_text(tg) for tg in (e.get("tags") or []) if tg and tg not in ("史纲",)]

        bg_lines = []
        if subtitle:
            bg_lines.append(f"核心定位：{subtitle}")
        if tags:
            bg_lines.append(f"关联关键词：{'、'.join(tags[:8])}")
        bg_lines.append("历史口径：依据《中国近现代史纲要》（2023年版）、《中国共产党简史》及党的三个历史决议整理。")

        cat = TRACK_TO_CAT.get(e.get("track") or "", "重大事件与社会变迁")
        # 会议/规划/军事/改革运动细化
        if any(k in title for k in ("全会", "一大", "二大", "三大", "四大", "五大", "六大", "七大", "八大", "十二大", "十三大", "十四大", "十五大", "十六大", "十七大", "十八大", "十九大", "二十大", "会议", "政协", "全国人民代表大会", "规划", "计划")):
            cat = "关键会议与政治路线"
        elif any(k in title for k in ("洋务运动", "维新运动", "五四运动", "一二·九运动", "新文化运动", "真理标准", "民主运动", "新政")):
            cat = "重大事件与社会变迁"
        elif any(k in title for k in ("战争", "起义", "战役", "长征", "事变", "反击", "斗争", "大罢工", "海战", "抗英", "抗战", "大战", "会师", "改编")):
            cat = "武装斗争与重要战役"

        grouped[cid].append({
            "sortYear": float(e.get("year") or 1900),
            "cat": cat,
            "title": title,
            "a": f"{date_str} · 中国近现代史" if date_str else "中国近现代史",
            "t": "\n\n".join(clean_paras),
            "tr": summary,
            "g": glosses[:16],
            "bg": "\n".join(bg_lines),
        })
        kept += 1

    # 写入输出目录
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for old_f in DATA_DIR.glob("*.json"):
        old_f.unlink()

    curriculum = []
    lesson_map = {}
    meta_map = {}
    wid_counter = 1
    total_count = 0

    for _pk, part_name, cid, cname in CHAPTERS:
        items = grouped.get(cid, [])
        if not items:
            continue
        # 本章综述放第一，其余按时间排序
        items.sort(key=lambda x: (0 if x["sortYear"] == -1 else 1, x["sortYear"], x["title"]))

        by_cat: dict[str, list[dict]] = defaultdict(list)
        for it in items:
            by_cat[it["cat"]].append(it)

        categories = []
        chunk_obj = {}
        cat_order = (
            "重大事件与社会变迁",
            "关键会议与政治路线",
            "武装斗争与重要战役",
            "重要文献与理论纲领",
        )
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
    print(f"Wrote 10 chapters, {total_count} topics (filtered history events={kept}, curated={len(CURATED_SUPPLEMENTS)}), total = {total_kb:.1f} KB")

    today = datetime.now().strftime("%Y-%m-%d")
    pack_meta = {
        "title": "中国近现代史纲要（1840—今）",
        "category": "历史与政治",
        "tags": ["近代史", "党史", "史纲", "时间线"],
        "summary": f"以2023年版《中国近现代史纲要》、《中国共产党简史》及党的三个历史决议为主导脉络，自1840年鸦片战争至今共 {total_count} 个权威专题，含核心结论、关键概念词条与历史评价。",
        "type": "app",
        "engine": "corpus",
        "dataBase": "./data",
        "corpus": {
            "format": "curriculum-sharded",
            "autoPreload": True,
            "wrapTitleBookMarks": False,
            "allGroupsLabel": "全部十个历史章节",
            "unitLabel": "专题",
            "searchPlaceholder": "搜索事件、条约、会议、文献或人物…",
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
                "gloss": "关键概念与史料词条",
                "glossModern": "关键概念与史料词条",
                "background": "历史地位与经验启示",
                "empty": "暂无附加说明。",
            },
        },
        "stats": f"{total_count} 专题",
        "updated": today,
        "pinned": True,
        "order": 3,
    }
    (OUT_DIR / "meta.json").write_text(json.dumps(pack_meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {OUT_DIR / 'meta.json'}")


if __name__ == "__main__":
    main()
