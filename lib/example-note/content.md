# 如何向本资料库新增学习资料

这份笔记用于演示 **`markdown`** 类型资料的零成本接入效果：你只需要写一份纯 `.md` 文件和一个 10 行的 `meta.json`，不用重复编写 HTML 网页，推送到仓库后即可自动出现在首页书架上，并享受统一的护眼暖纸浅色 / 低眩光深色主题与自动目录。

## 支持的 3 种资料形态

| `type` 值 | 适用场景 | 目录示例 | 打开方式 |
| :--- | :--- | :--- | :--- |
| `app` | 单文件 HTML 或多文件交互应用（含按需加载数据的专题） | `lib/gd-yuwen/index.html` | 首页卡片直接进入 |
| `markdown` | 日常速记、知识清单、学习总结 | `lib/example-note/content.md` | 内置 Markdown 阅读器渲染 |
| `external` | 几十 MB 的 PDF、视频、网盘/Releases 文件 | 仅需 `lib/<slug>/meta.json` | 新标签页打开外部链接 |

## 新增步骤速查

1. 在 `lib/` 下创建新目录，例如 `lib/english-grammar/`。
2. 放入你的内容文件（如 `index.html` 或 `content.md`）。
3. 编写 `meta.json`：

```json
{
  "title": "英语语法核心笔记",
  "category": "外语学习",
  "tags": ["英语", "语法"],
  "summary": "高频时态、从句与常见易错点精简整理。",
  "type": "markdown",
  "entry": "./content.md",
  "updated": "2026-12-20"
}
```

4. 提交并推送至 GitHub `main` 分支，Actions 工作流会自动运行 `python3 scripts/build_catalog.py` 更新 `catalog.json` 并上线。

## 编写小贴士

> 全部内部路径请使用相对路径（如 `./data/g1.json`、`../../shared/theme.css`），不要以 `/` 开头，这样无论部署在用户主站点还是子仓库路径下都能正常工作。

- 若专题体积超过 **2 MB**（例如全学段课文库），推荐参考 `lib/gd-yuwen/` 将正文数据按章节/年级拆分为 JSON，首屏秒开且 Git 仓库轻盈。
- 同一 `github.io` 域名下共享 `localStorage`：主题键统一使用 `hub_theme`，专题自己的阅读进度等请加上专题前缀（如 `gd_yuwen_last`）避免键名冲突。

## 跨仓库复用右侧「感悟」浮窗

在任何其他静态托管仓库页面（例如 `world-history-map`）的 `</body>` 前加入 1 行脚本即可直接接入同一个私有感悟库：

```html
<script
  src="https://duanyunlun.github.io/study-hub/shared/widget.js"
  data-topic="world-history-map"
  data-topic-title="世界历史地图"
  defer
></script>
```

浮窗自带作用域隔离样式，会自动适配宿主网页的深浅色主题并共享本机已配置的私有仓库 Token。
