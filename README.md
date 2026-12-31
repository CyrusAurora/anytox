# AnyToX

把 Markdown、表格、PDF 或网页变成一个 HTML 文件：平时当文章读，按一下 P 就是幻灯片。

[English](README.en.md) · [在线试用](https://cyrusaurora.github.io/anytox/)

![同一份文件的文章视图和幻灯片视图](docs/screenshots/hero.zh.png)

## 能做什么

- **只有一个文件。** 图表、样式和编辑器都在这个 `.html` 里，不联网也能打开。发给别人，对方双击就能看。
- **表格自动画成图。** 数字卡片可以写成公式，从表格里算出来；在文件里改一个数，图和数字一起变。
- **文章和幻灯片是同一份内容。** 按 P 切换，幻灯片自动分页，内容放不下时自动续页。
- **打开就能改。** 改字、调整章节顺序、换主题，保存回原文件。
- **导出 PDF、PNG 和 Markdown。** 幻灯片导出 PDF 时一页一张。
- **手机上也能好好读。** 文章、图表和流程图会按屏幕宽度重新排版，竖屏看幻灯片时每页铺满屏幕。

## 快速开始

需要 Node.js 22.12 或更高版本。

```sh
npx anytox report.md
```

在 `report.md` 旁边生成 `report.html`。其他常见用法：

```sh
npx anytox sales.csv --deck            # 表格直接做成幻灯片
npx anytox paper.pdf --theme mono      # PDF 转成可读的网页
npx anytox https://example.com/post    # 把一篇网页文章存成单个文件
cat notes.txt | npx anytox - -o notes.html
```

不想装任何东西，可以用[网页版](https://cyrusaurora.github.io/anytox/)：拖进文件，选主题，下载 `.html`。转换全程在你的浏览器里完成，文件不会上传。

## 写 Markdown 时可以用的东西

| 写法 | 效果 |
| --- | --- |
| 普通表格 | 数值列自动画成折线图或柱状图，表格保留 |
| `> [!TIP]`、`> [!NOTE]`、`> [!WARNING]` | 提示框 |
| 引用最后一行以 `— ` 开头 | 带出处的引语 |
| ` ```flow ` 代码块 | 流程图，例如 `A[开始] --> B{判断}` |
| `- **标签：** 数值` 列表 | 数字卡片 |
| `- **全年合计：** =sum(销量)` | 从表格算出的数字卡片，表格改了它跟着变 |
| `<!-- notes: ... -->` | 演讲者备注，只在幻灯片视图出现 |
| 文件开头的 front matter | `title`、`subtitle`、`theme`、`lang`、`author`、`date` |

完整说明见 [docs/writing.md](docs/writing.md)。

## 六套主题

`paper`、`ink`、`studio`、`sage`、`mono`、`dusk`，每套都有浅色和深色，会跟随系统设置，也可以在文件里手动切换。

![六套主题下的同一张幻灯片](docs/screenshots/themes.zh.png)

## 手机上

![手机上的网页版、文章视图和幻灯片视图](docs/screenshots/mobile.zh.png)

## 导出

```sh
npx anytox pdf report.html             # A4，整页带主题背景
npx anytox pdf report.html --deck      # 每页一张幻灯片
npx anytox png report.html --slide 2   # 第 2 张幻灯片的图片
npx anytox md report.html              # 拿回 Markdown
```

PDF 和 PNG 用的是你电脑上已有的 Chrome、Edge 或 Chromium。找不到时，用环境变量 `ANYTOX_BROWSER` 指定浏览器路径。

## 用 AI 整理结构（可选）

没有标题的长文、从 PDF 抽出来的文字，可以交给模型分章节、起标题：

```sh
ANYTOX_API_KEY=... npx anytox report.md --ai --base-url https://api.example.com/v1 --model model-name
```

模型只决定在哪里分段、每段叫什么。正文原样保留，数字不经过模型。你已经写好的标题会保留。用你自己的 API Key：任何兼容 OpenAI 接口的服务都可以，用 `--base-url` 和 `--model` 指定，密钥放在环境变量 `ANYTOX_API_KEY` 里。没有预置的服务商。网页版也有同样的功能，密钥只保存在你的浏览器里。

## 给 AI 助手用

AnyToX 自带 MCP 服务和一份 skill，编程助手可以直接调用它来生成、读取和修改文件。

```json
{
  "mcpServers": {
    "anytox": { "command": "npx", "args": ["-y", "anytox", "mcp"] }
  }
}
```

skill 在 [`skills/anytox`](skills/anytox/SKILL.md)，复制到你的助手存放 skills 的目录即可。

## 文档

- [Markdown 写法](docs/writing.md)
- [命令行](docs/cli.md)
- [网页版与自行部署](docs/web.md)
- [MCP 与 skill](docs/agents.md)
- [文件格式（Doc JSON）](docs/format.md)
- [架构](docs/architecture.md)
- [参与开发](CONTRIBUTING.md) · [安全](SECURITY.md)

## 许可

[MIT](LICENSE)

感谢 [HTML Anything](https://github.com/nexu-io/openmotion/tree/legacy) 带来的启发。
