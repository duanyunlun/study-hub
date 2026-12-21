# 个人学习资料库（Study Hub）

在线阅读：<https://duanyunlun.github.io/study-hub/>

一套零依赖、护眼浅/深色主题统一、支持**任意形态静态学习资料**的书架架构，通过 GitHub Actions 自动构建并部署至 GitHub Pages。

## 许可与版权声明（严禁商业用途）

- 本仓库原创代码、页面模板、编排与注释资料采用 **[CC BY-NC-ND 4.0（署名-非商业性使用-禁止演绎 4.0）](./LICENSE)** 许可协议。
- **严禁任何形式的商业用途**：禁止出售、付费打包、付费课程/培训分发、广告营利转载及商业抓取/训练，仅限个人学习与非营利交流。
- 收录的第三方文学作品/课文版权归原作者及原出版机构所有；如有异议请通过 GitHub Issue 联系，核实后第一时间删除。

## 目录结构

```text
.
├── .nojekyll                  # 禁用 Jekyll
├── index.html                 # 书架门户首页（分类/标签/搜索/收藏/最近阅读/主题同步）
├── catalog.json               # 自动生成的资料索引（由 scripts/build_catalog.py 产出）
├── shared/
│   ├── theme.css              # 全站统一的护眼暖纸浅色 & 低眩光深色变量
│   ├── shell.js               # 主题同步（hub_theme）与最近阅读记录（hub_recent）
│   ├── notes.js               # 跨设备云端感悟同步引擎（GitHub 私有库 API）
│   └── widget.js              # 可嵌入任意静态仓库的右侧「感悟」浮窗组件
├── notes/
│   └── index.html             # 「我的感悟集」统一汇总管理页
├── viewers/
│   └── md/index.html          # 零依赖轻量 Markdown 阅读器（自动生成 TOC）
├── lib/                       # 每个专题一个独立子目录
│   ├── gd-yuwen/              # 示例1：拆包按需加载的专题应用（语文全集）
│   └── example-note/          # 示例2：纯 Markdown 笔记（通过 viewers/md/ 打开）
├── scripts/
│   └── build_catalog.py       # 扫描 lib/*/meta.json -> 生成 catalog.json
└── .github/workflows/
    └── pages.yml              # Push 到 main 自动重建索引并部署 GitHub Pages
```

## 跨设备实时「感悟集」（私有笔记库同步）

- 公开站 `study-hub` 不存储任何个人隐私或密钥；所有感悟均通过 GitHub REST API 实时读写到你自己的私有仓库 **`duanyunlun/study-notes`**（标准 YAML Frontmatter + Markdown，可直接用 Obsidian 打开）。
- 在新设备首次使用时，点击顶栏「**同步设置**」或感悟卡片中的「**连接私有笔记库**」：
  1. 前往 GitHub 创建一个 **Fine-grained Personal Access Token**；
  2. **Repository access** 选择 `Only select repositories` → 仅勾选 `study-notes`；
  3. **Repository permissions** → `Contents` 设为 `Read and write`，粘贴保存即可。
- 配置完成后，任意学习页面右侧边缘都会出现可展开的「**感悟**」浮窗，点击即可实时写感悟、打标签、标记「已读 / 重点收藏」（按需拉取云端，不打扰纯阅读）；在 **[我的感悟集](./notes/)** 可按专题、状态、标签与关键词统一管理、导出 Markdown 或一键回跳原文。

### 将感悟入口接入其他静态托管仓库（1 行代码）

在同域名（`https://duanyunlun.github.io/<仓库名>/`）下的任意其他静态网页 `</body>` 前加入以下 1 行脚本，即可自动共享本机私有库 Token 与深浅色主题，并在右侧出现同一套感悟浮窗：

```html
<script src="https://duanyunlun.github.io/study-hub/shared/widget.js" defer></script>
```

可选 `data-*` 属性自定义专题名与文档键，或供单页应用在切换视图时动态更新：

```html
<script
  src="https://duanyunlun.github.io/study-hub/shared/widget.js"
  data-topic="world-history-map"
  data-topic-title="世界历史地图"
  defer
></script>
<script>
  // 单页应用切换内容时可选调用
  window.StudyNotesWidget?.setContext({
    docKey: "world-history-map/roman-empire",
    title: "罗马帝国时期",
    topic: "world-history-map",
    topicTitle: "世界历史地图",
    url: location.href
  });
</script>
```

## 新增一份学习资料（3 步）

1. 在 `lib/` 下新建一个目录，例如 `lib/linux-notes/`。
2. 放入内容文件（单文件 `index.html`、多文件应用，或纯 `content.md`）。
3. 编写 `lib/linux-notes/meta.json`：

```json
{
  "title": "Linux 常用命令速查",
  "category": "技术与编程",
  "tags": ["Linux", "命令行"],
  "summary": "日常高频命令与排查场景速查。",
  "type": "markdown",
  "entry": "./content.md",
  "updated": "2026-12-20"
}
```

- `type` 支持 3 种：
  - `"app"`：独立单文件或多文件网页（默认入口 `./index.html`）。
  - `"markdown"`：纯 Markdown 笔记（默认入口 `./content.md`，自动用 `./viewers/md/` 渲染）。
  - `"external"`：大文件外链（如 Releases / 网盘 PDF），改填 `"externalUrl": "https://..."`。

## 部署方式

### 方式一：GitHub Pages（适合公开资料）
1. 在 GitHub 创建公开仓库（推荐命名为 `<你的用户名>.github.io`，或任意仓库名如 `study-hub`）。
2. 在本目录执行：
   ```bash
   git init -b main
   git add .
   git commit -m "init study hub"
   git remote add origin https://github.com/<你的用户名>/<仓库名>.git
   git push -u origin main
   ```
3. 打开仓库 **Settings → Pages → Build and deployment**，Source 选择 **GitHub Actions**，等待工作流完成即可访问。

### 方式二：Cloudflare Pages（适合私有仓库或需登录访问）
1. 创建 **Private** GitHub 仓库并推送本目录。
2. 在 Cloudflare Pages 连接该仓库：
   - Build command：`python3 scripts/build_catalog.py`
   - Build output directory：`/`
3. 如需仅自己访问，可在 Cloudflare Zero Trust → Access 中免费加一层邮箱验证码登录保护。

## 本地预览

浏览器直接双击 `index.html` 会因 `fetch('./catalog.json')` 受 `file://` 限制，请在终端启动任意本地静态服务预览：

```bash
python3 -m http.server 8080
# 打开 http://localhost:8080/
```
