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
│   └── shell.js               # 主题同步（hub_theme）与最近阅读记录（hub_recent）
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
