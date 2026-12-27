# 个人云端知识库接入指南（v3.0）

当前站点采用 **「统一微内核 + 可插拔知识包（Knowledge Pack）」** 架构：不同形态的知识库保留各自最合适的存储和阅读体验，同时共享统一的登录门禁、护眼深浅色主题、全局搜索（`Ctrl K`）、右侧「感悟」抽屉与 `[[双向引用]]` 认知网络。

## 一、支持的 5 种知识包引擎

| 引擎（`engine`） | 存储位置 | 适用场景 | 是否需要重新部署 |
| :--- | :--- | :--- | :--- |
| `anthology`（云端文集） | Firestore（`collections` + `documents`） | 某位作者的文章集、读书笔记合集、课程讲义、随笔专栏 | **无需部署**，网页直接创建并批量导入 |
| `doc`（单篇笔记） | Firestore（`documents`） | 临时速记、独立长文、单个 `.md` 导入 | **无需部署**，网页直接新建/导入 |
| `corpus`（静态分片语料） | 仓库 `lib/<slug>/data/` | 几千篇固定语料（如 `gd-yuwen` 广东语文全集），含原文/译文/译注多栏对照 | 推送仓库并部署（零 Firestore 读取消耗） |
| `anthology`（静态文集） | 仓库 `lib/<slug>/data/` | 大部头只读作者文集或公开讲义合集 | 推送仓库并部署（零 Firestore 读取消耗） |
| `embed`（交互应用容器） | 仓库 `lib/<slug>/index.html` | 历史地图、时间轴、可视化工具、刷题器等任意独立 HTML/JS 应用 | 推送仓库并部署，主站自动通过 `/kb/<slug>` 套壳 |
| `external`（外部资料） | 仅 `lib/<slug>/meta.json` | 大体积 PDF、视频、网盘链接 | 推送仓库并部署 |

---

## 二、最常用的扩展方式：云端文集 + 批量导入（免部署）

1. 点击顶栏或书架右上角的 **「+ 新建知识库」**。
2. 填写合集名称（如《鲁迅杂文选》）、分类、默认作者与简介。
3. 可直接选择：
   - **批量导入文件夹**：自动读取文件夹内所有 `.md` / `.markdown` / `.txt` 文件，子目录名自动映射为「分组 / 章节」。
   - **多选导入 `.md`**：一次导入多篇文章。
   - **导入 JSON**：支持包含 `title`、`author`、`group`、`source`、`tags`、`summary`、`content`、`order` 字段的数组。
4. 支持在 Markdown 顶部书写 YAML Frontmatter（`title`、`author`、`group`、`source`、`tags`、`summary`、`order`），未填写时自动从 `# 一级标题` 和文件名提取。

---

## 三、双向引用语法 `[[...]]`

在任意云端笔记、文集文章或右侧「感悟」抽屉中，点击 **「[[ 插入引用」** 即可快速搜索并跨库插入引用：

- `[[岳阳楼记]]`：按标题匹配并跳转
- `[[gd-yuwen/w0109|岳阳楼记]]`：按 `docKey` 精准匹配并自定义显示文字
- 目标篇目（包括语文课文、文集文章、独立笔记与本指南）底部会自动汇总所有 **反向引用（Backlinks）**。

示例：在学习古文写作时，可以随时关联 [[gd-yuwen/w0001|一去二三里]] 或打开 `Ctrl K` 搜索全库内容。

---

## 四、向仓库嵌入新的静态知识库

### 1. 嵌入独立交互应用（`engine: "embed"`）

在 `lib/<slug>/` 放置你的 `index.html` 与资源文件，并添加 `meta.json`：

```json
{
  "title": "世界历史时间轴",
  "category": "人文历史",
  "tags": ["历史", "时间轴"],
  "summary": "可交互的世界历史节点与地图专题。",
  "type": "app",
  "engine": "embed",
  "entry": "./index.html",
  "updated": "2026-12-27",
  "order": 20
}
```

主站会自动提供 `/kb/<slug>` 宿主页面，包含统一顶栏、私有账号门禁和右侧「感悟」抽屉。子页面可选引入 `/shared/embed-bridge.js` 实现深浅色同步和动态感悟上下文切换：

```html
<script src="/shared/embed-bridge.js"></script>
<script>
  window.StudyHubBridge?.onTheme((theme) => {
    document.documentElement.setAttribute('data-theme', theme);
  });
  window.StudyHubBridge?.setContext({
    docKey: 'world-history/roman-empire',
    title: '罗马帝国时期',
    author: ''
  });
</script>
```

### 2. 嵌入静态分片语料（`engine: "corpus"`）

参考 `lib/gd-yuwen/meta.json`：将索引 `index.json` 与按章节拆分的 `<groupId>.json` 放入 `lib/<slug>/data/`，在 `meta.json` 声明 `"engine": "corpus"`、`"dataBase": "./data"` 和 `"corpus"` 显示配置，运行 `python3 scripts/build_catalog.py` 后提交部署即可。

### 3. 嵌入静态只读文集（`engine: "anthology"`）

在 `lib/<slug>/data/index.json` 放置文章列表：

```json
{
  "items": [
    {
      "id": "essay-01",
      "title": "篇目一",
      "author": "作者名",
      "group": "第一卷",
      "source": "初刊于 1930",
      "tags": ["随笔"],
      "summary": "摘要",
      "body": "# 正文 Markdown…"
    }
  ]
}
```

也可把正文拆成独立 `.md` 文件，将 `"body"` 替换为 `"file": "./essay-01.md"`，由阅读器按需拉取。
