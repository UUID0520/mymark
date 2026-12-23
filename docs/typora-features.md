# Typora 桌面版功能清单

本清单按使用场景归纳了 [1.14 稳定版](https://typora.io/releases/windows)的 91 项操作（A01–A91）和 [2.0 Beta](https://docs.typora.io/changelogs)的 24 项新增或变化（B01–B24）。点击功能名可查官方说明，MyMark 的实现情况见[功能对照表](./typora-comparison.md)。

资料整理于 2026 年 12 月 20 日，范围涵盖 Windows、macOS 和 Linux 桌面版。12 月 21 日复核 P0 和主要差距时，参考了 1.14.18 稳定版发布说明与 2.0.0-beta5 更新记录。Typora 侧的行为以各条链接中的官方说明为依据。

> MyMark 当前以 A01–A91 为追平范围。2.0 Beta 的 B01–B24 暂缓，功能说明保留供查阅。MyMark 的验收步骤和默认快捷键见[操作实例](./typora-operation-examples.md)。

Typora 把编辑和预览放在同一页面。写作时直接看到标题、表格和公式，光标移入行内格式时可以修改标记，保存的仍是普通 Markdown 文件。[编辑示例](https://support.typora.io/Quick-Start/)

## 按场景查找

| 场景             | 对应章节                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------- |
| 写作与排版       | [编辑与阅读](#编辑与阅读)、[文本与段落](#文本与段落)、[列表与表格](#列表与表格)           |
| 长文与校对       | [大纲与文档引用](#大纲与文档引用)、[输入辅助与校对](#输入辅助与校对)                      |
| 技术文档         | [图片与嵌入内容](#图片与嵌入内容)、[代码、公式与图表](#代码公式与图表)                    |
| 管理本地文件     | [文件管理与检索](#文件管理与检索)、[保存与恢复](#保存与恢复)                              |
| 文档交付与个性化 | [导入、导出与打印](#导入导出与打印)、[主题与系统集成](#主题与系统集成)                    |
| 2.0 Beta         | [多文档与导航](#多文档与导航)、[写作与审阅](#写作与审阅)、[AI、同步与扩展](#ai同步与扩展) |

### 哪些功能需要额外配置？

- [导出 PDF、HTML 和图片](https://support.typora.io/Export/)可以直接使用。[Word、EPUB、LaTeX 等格式转换](https://support.typora.io/Install-and-Use-Pandoc/)需要 Pandoc。
- [本地图片管理](https://support.typora.io/Images/)可直接使用。[图床上传](https://support.typora.io/Upload-Image/)需要配置外部工具。
- 1.x [借助网盘客户端同步](https://support.typora.io/Sync/)。2.0 Beta 可[直接连接 WebDAV 或 OneDrive](https://docs.typora.io/guide/folder-sync)。
- [2.0 Beta 的 AI 功能](https://docs.typora.io/guide/ai)需要接入模型或编码助手。

## 1.14 稳定版

### 编辑与阅读

| 编号 | 功能                                                               | 操作与适用条件                                                                        |
| ---- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| A01  | [即时渲染](https://support.typora.io/Markdown-Reference/)          | 直接输入 Markdown。输入完 `**重点**` 就能看到加粗效果，把光标移回文字中间可编辑标记。 |
| A02  | [源码模式](https://support.typora.io/What%27s-New-1.13/)           | 按 `Ctrl + /`（macOS 用 `⌘ + /`）切换排版视图与完整源码，并保留滚动位置。             |
| A03  | [只读模式](https://typora.io/releases/windows)                     | 阅读时避免误改正文。自 1.14.15 起，只读模式下可单击打开链接。                         |
| A04  | [专注模式](https://support.typora.io/Focus-and-Typewriter-Mode/)   | 按 `F8` 淡化当前行或内容块之外的文字。                                                |
| A05  | [打字机模式](https://support.typora.io/Focus-and-Typewriter-Mode/) | 按 `F9` 让输入行停在窗口中部。可设置鼠标移动光标时是否也保持居中。                    |
| A06  | [全屏与侧栏](https://support.typora.io/Shortcut-Keys/)             | 全屏写作，按需显示或隐藏侧栏，切换大纲、文件树和文章列表。                            |
| A07  | [视图缩放](https://support.typora.io/Zoom/)                        | 放大、缩小、重置视图。可启用修饰键配合滚轮缩放。                                      |
| A08  | [浮动工具栏](https://support.typora.io/What%27s-New-1.14/)         | 从 1.14 起可在「视图」或「外观」中开启。也能通过右键菜单设置格式。                    |

### 文本与段落

| 编号 | 功能                                                          | 操作与适用条件                                                            |
| ---- | ------------------------------------------------------------- | ------------------------------------------------------------------------- |
| A09  | [标题与正文](https://support.typora.io/Shortcut-Keys/)        | 设置一至六级标题，升降标题级别，或将标题转回正文。                        |
| A10  | [换段与换行](https://support.typora.io/Line-Break/)           | 用 `Enter` 分段，`Shift + Enter` 在段内换行。可配置单换行的显示方式。     |
| A11  | [行内格式](https://support.typora.io/Markdown-Reference/)     | 加粗、斜体、删除线、行内代码、下划线和清除格式。下划线使用 HTML 标记。    |
| A12  | [高亮与上下标](https://support.typora.io/Markdown-Reference/) | 按需在 Markdown 设置中开启 `==重点==`、`H~2~O` 和 `x^2^` 等扩展写法。     |
| A13  | [引用与分隔线](https://support.typora.io/Markdown-Reference/) | 输入 `>` 创建引用，可多层嵌套。使用 `---` 等标记分隔正文。                |
| A14  | [提示块](https://support.typora.io/What%27s-New-1.8/)         | 开启 GitHub 风格提示块后，可插入 NOTE、TIP、IMPORTANT、WARNING、CAUTION。 |
| A15  | [表情补全](https://support.typora.io/Markdown-Reference/)     | 输入冒号和名称前缀，从候选列表插入 Emoji。                                |
| A16  | [严格模式](https://support.typora.io/Strict-Mode/)            | 开启后按更严格的规则解析标题空格、列表缩进等，便于与 GFM 兼容。           |

### 列表与表格

| 编号 | 功能                                                             | 操作与适用条件                                                              |
| ---- | ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| A17  | [列表类型](https://typora.io/)                                   | 在有序、无序和任务列表之间切换，用 `Tab` 和 `Shift + Tab` 调整嵌套层级。    |
| A18  | [任务勾选](https://support.typora.io/Task-List/)                 | 单击复选框切换完成状态，结果写回 Markdown 的 `[ ]` 或 `[x]`。               |
| A19  | [移动段落与列表项](https://support.typora.io/What%27s-New-1.11/) | 用 `Alt + ↑` 或 `Alt + ↓` 上下调整段落、列表项或表格行的位置。              |
| A20  | [创建表格](https://support.typora.io/Table-Editing/)             | 输入 GFM 表头或从菜单插入表格，可用网格选择或数字指定行列数。               |
| A21  | [增删与选择](https://support.typora.io/Table-Editing/)           | 用右键菜单增删行列，使用快捷键选中单元格或整行，在表格末尾用 `Tab` 追加行。 |
| A22  | [行列重排](https://support.typora.io/Table-Editing/)             | 拖动行的左边缘或列的上边缘调整顺序。                                        |
| A23  | [列对齐](https://support.typora.io/Table-Editing/)               | 按列设置左对齐、居中或右对齐，切回源码可看到对应的对齐标记。                |

### 大纲与文档引用

| 编号 | 功能                                                   | 操作与适用条件                                                                             |
| ---- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| A24  | [大纲导航](https://support.typora.io/Outline/)         | 按标题层级生成侧栏大纲，支持平铺、折叠、搜索、跳转和高亮当前章节。                         |
| A25  | [正文目录](https://support.typora.io/TOC/)             | 单独输入 `[TOC]` 后回车，目录随标题变化而更新，可随 HTML、PDF 导出。                       |
| A26  | [网页链接](https://support.typora.io/Links/)           | 创建行内链接、引用式链接、自动链接或 HTML 链接。                                           |
| A27  | [标题锚点](https://support.typora.io/File-Management/) | 链接到本篇标题，或用 `guide.md#install` 跳到另一篇文档的指定章节。                         |
| A28  | [文件链接](https://support.typora.io/File-Management/) | 使用相对或绝对路径链接文件和文件夹。把文件拖入正文可生成链接，目标文件缺失时可按提示创建。 |
| A29  | [脚注](https://support.typora.io/Markdown-Reference/)  | 在正文插入 `[^1]` 并写出脚注定义，悬停查看内容。                                           |
| A30  | [YAML 元数据](https://support.typora.io/YAML/)         | 在文首设置标题、作者、日期等属性。也可按文件指定图片根路径、PDF 页眉页脚或 HTML 附加内容。 |

### 输入辅助与校对

| 编号 | 功能                                                      | 操作与适用条件                                                                                |
| ---- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| A31  | [成对输入](https://support.typora.io/Auto-Pair/)          | 自动补全括号和引号，可选配对 Markdown 标记。选中文字后输入标记可包裹选区。                    |
| A32  | [智能标点](https://support.typora.io/SmartyPants/)        | 把直引号、连续短横转换为排版符号，可选择输入时改写或仅在渲染时转换。                          |
| A33  | [按内容删除](https://support.typora.io/Delete-Range/)     | 同一条删除命令在普通段落中删句，在表格中删行，在代码和公式块中删当前行。                      |
| A34  | [富文本粘贴](https://support.typora.io/Copy-and-Paste/)   | 从网页等复制包含 HTML 格式的内容，粘贴时将可识别的结构转为 Markdown。                         |
| A35  | [纯文本粘贴](https://support.typora.io/Copy-and-Paste/)   | 按 `Ctrl + Shift + V`（macOS 用 `⌘ + Shift + V`）忽略剪贴板样式，按文本或 Markdown 源码插入。 |
| A36  | [多种复制方式](https://support.typora.io/Copy-and-Paste/) | 复制带样式内容、去主题样式的内容、Markdown 源码或 HTML 代码。                                 |
| A37  | [拼写检查](https://support.typora.io/Spellcheck/)         | 可选择词典并学习或移除词汇。词典语言选为中文或日文时，只检查其中的英文单词。                  |
| A38  | [字数统计](https://support.typora.io/Word-Count/)         | 查看全文的字词数、字符数、行数、预计阅读时间，选中文本可单独统计。阅读速度可调整。            |

### 图片与嵌入内容

| 编号 | 功能                                                          | 操作与适用条件                                                                                             |
| ---- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| A39  | [插入图片](https://support.typora.io/Images/)                 | 可拖入本地或网页图片、粘贴截图、选择文件，或直接输入图片链接。                                             |
| A40  | [存放位置](https://support.typora.io/Images/)                 | 保留原路径、复制到指定文件夹或交给上传工具。可全局设置，也可为单篇指定资源目录。                           |
| A41  | [路径规则](https://support.typora.io/Images/)                 | 优先使用相对路径，按需补 `./` 前缀、转义空格，或通过 `typora-root-url` 指定站点根目录。                    |
| A42  | [图片尺寸](https://support.typora.io/Resize-Image/)           | 通过 HTML 的 `<img>` 设置显示宽高或缩放比例，保留原图尺寸。                                                |
| A43  | [单图管理](https://support.typora.io/Images/)                 | 复制、移动或重命名图片。删除正文引用可保留原文件，右键「删除图片」会同时删除磁盘原图。                     |
| A44  | [批量归档](https://support.typora.io/Images/)                 | 将文章里的图片统一复制或移动到新目录，下载远程图片并更新正文引用。                                         |
| A45  | [文稿与图片联动](https://support.typora.io/What%27s-New-1.3/#auto-move-image-folder) | 在文件树内改名或移动当前文稿时，若图片目录按 `${filename}.assets` 等规则命名，可按提示一起迁移并更新引用。macOS 上在 Finder 等应用外改名或移动文稿也可触发联动。 |
| A46  | [图床上传](https://support.typora.io/Upload-Image/)           | 配置并测试 PicGo、iPic 或自定义命令后，可单张上传、批量上传本地图片或在插入时自动上传。                    |
| A47  | [HTML 片段](https://support.typora.io/HTML/)                  | 预览行内 HTML、实体和块级 HTML，块级内容可在源码和渲染结果之间切换。                                       |
| A48  | [媒体嵌入](https://support.typora.io/Media/)                  | 用 HTML 嵌入音频、视频和允许嵌入的网页。播放效果受媒体格式和目标网站限制。                                 |

### 代码、公式与图表

| 编号 | 功能                                                                   | 操作与适用条件                                                                     |
| ---- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A49  | [代码高亮](https://support.typora.io/Code-Fences/)                     | 插入围栏代码块，选择或更换语言。可指定默认语言或沿用上次选择。                     |
| A50  | [代码编辑](https://support.typora.io/Code-Fences/)                     | 显示行号、自动缩进、设置缩进宽度、切换折行或横向滚动，单独复制代码内容。           |
| A51  | [数学公式](https://support.typora.io/Math/)                            | 使用 MathJax 渲染 `$$` 公式块。启用行内公式后，可在正文插入 `$x^2$` 等表达式。     |
| A52  | [公式分隔符](https://support.typora.io/What%27s-New-1.11/)             | 开启选项后可识别 LaTeX 的 `\(…\)` 和 `\[…\]`，便于粘贴其他工具生成的公式。         |
| A53  | [公式编号与引用](https://support.typora.io/Math/)                      | 启用公式自动编号后，用 `\label` 标记公式、用 `\ref` 引用编号。                     |
| A54  | [学科扩展](https://support.typora.io/Math/)                            | 支持化学方程式和物理符号，物理宏包需单独开启。MathJax 支持的 TeX 命令有范围限制。  |
| A55  | [Mermaid 图表](https://support.typora.io/Draw-Diagrams-With-Markdown/) | 启用图表后，可用文本生成流程图、时序图、甘特图、类图、状态图、思维导图和时间线等。 |
| A56  | [其他图表语法](https://support.typora.io/Draw-Diagrams-With-Markdown/) | 也能用 `flow` 及 `sequence` 代码块分别绘制流程图和时序图。                         |
| A57  | [单图输出](https://support.typora.io/Draw-Diagrams-With-Markdown/)     | 复制渲染后的图表，或单独另存为 SVG、PNG、JPG。                                     |

### 文件管理与检索

| 编号 | 功能                                                           | 操作与适用条件                                                                                              |
| ---- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| A58  | [文档与窗口](https://support.typora.io/Shortcut-Keys/)         | 新建、打开、保存、另存或创建副本，切换窗口，重新打开刚关闭的文档。1.x 的新建标签页仅限 macOS。              |
| A59  | [打开文件夹](https://support.typora.io/File-Management/)       | 查看树形目录或文章列表。直接打开单篇文件时也能浏览其所在目录。                                              |
| A60  | [文件操作](https://support.typora.io/File-Management/)         | 新建文件和文件夹、复制、重命名、拖动、移入回收站、复制路径或在系统文件管理器中定位。                        |
| A61  | [撤销文件操作](https://support.typora.io/File-Management/)     | 仅可尝试撤销上一次移动或重命名。撤销删除限 macOS，目标路径冲突时可能失败。                                  |
| A62  | [排序与分组](https://support.typora.io/File-Management/)       | 按自然顺序、字母、修改时间或创建时间排序，选择是否按文件夹分组。                                            |
| A63  | [筛选与键盘导航](https://support.typora.io/What%27s-New-1.14/) | 1.14 起可显示隐藏项或非 Markdown 文件，用通配规则过滤文件，在文件树中用键盘导航。                           |
| A64  | [外部变更](https://support.typora.io/File-Management/)         | 监听目录变化并刷新树和列表，必要时可手动刷新。                                                              |
| A65  | [最近访问与固定](https://support.typora.io/File-Management/)   | 查看或清理最近打开的文件和文件夹，固定常用目录。                                                            |
| A66  | [快速打开](https://support.typora.io/Search/)                  | 按文件名模糊匹配当前目录或最近文件。Windows、Linux 用 `Ctrl + P`，macOS 用 `⌘ + Shift + O`。                |
| A67  | [单篇查找替换](https://support.typora.io/Search/)              | 在当前文件查找、逐个或全部替换。支持区分大小写、匹配全词、使用正则表达式和捕获组。                          |
| A68  | [跨文件搜索](https://support.typora.io/File-Management/)       | 在当前目录跨文件搜索正文，可区分大小写、匹配全词或使用正则。也可搜 `#标签` 文本，1.x 没有独立的标签管理器。 |

### 保存与恢复

| 编号 | 功能                                                       | 操作与适用条件                                                                              |
| ---- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| A69  | [启动行为](https://support.typora.io/Launch-Options/)      | 选择新建文档、恢复上次的文件或目录、打开指定目录。macOS 还受系统窗口恢复设置影响。          |
| A70  | [自动保存](https://support.typora.io/Auto-Save/)           | macOS 由系统安排。Windows 和 Linux 可在偏好设置中开启，在高级配置中调整间隔。               |
| A71  | [恢复未保存草稿](https://support.typora.io/Auto-Save/)     | Windows 和 Linux 可从文件设置中查找自动备份的草稿，即使没有开启自动保存也可尝试恢复。       |
| A72  | [浏览历史版本](https://support.typora.io/Version-Control/) | macOS 可通过系统版本功能浏览并恢复旧稿。Windows 和 Linux 的 1.x 仅提供草稿恢复。            |
| A73  | [跨设备同步](https://support.typora.io/Sync/)              | 1.x 可把 Markdown 和附件放入 iCloud Drive、OneDrive、Dropbox 等同步目录，由相应客户端同步。 |

### 导入、导出与打印

| 编号 | 功能                                                              | 操作与适用条件                                                                                                 |
| ---- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| A74  | [HTML 导出](https://support.typora.io/Export/)                    | 内置带样式和无样式两种 HTML 导出。前者可选择主题、添加大纲侧栏和自定义页面内容。                               |
| A75  | [PDF 与打印](https://support.typora.io/Export/#pdf)               | 直接打印或导出 PDF，可设纸张、页边距和主题。PDF 可根据标题生成[章节书签](https://support.typora.io/Outline/#export-with-outline)。 |
| A76  | [PDF 排版](https://support.typora.io/Export/)                     | 设置每个一级标题前分页，添加自定义封面、页眉页脚、页码和文档元数据。                                           |
| A77  | [整篇导出为图片](https://support.typora.io/Export/)               | 选择输出宽度、字号、主题和图片质量，适合分享长图。                                                             |
| A78  | [导入其他格式](https://support.typora.io/Install-and-Use-Pandoc/) | 安装 Pandoc 后可将 DOCX、EPUB、LaTeX、RST、Org、OPML 等文件转为 Markdown。                                     |
| A79  | [导出其他格式](https://support.typora.io/Export/)                 | 借助 Pandoc 输出 Word、ODT、RTF、EPUB、LaTeX、MediaWiki、Reveal.js 等格式。不同格式保留的样式可能不同。        |
| A80  | [输出模板](https://support.typora.io/Export/)                     | 可指定 Word 样式参考文档、EPUB 封面和 CSS。使用 LaTeX 路径生成 PDF 时还要配置相应引擎。                        |
| A81  | [导出预设](https://support.typora.io/Export/)                     | 增删、排序、命名导出项，指定保存位置与导出后动作，可复用上次设置或覆盖上次输出。                               |
| A82  | [自定义转换](https://support.typora.io/Markdown-Export/)          | 可将 Pandoc 参数或外部命令保存成导出项，用于切换 Markdown 方言或调用 Prettier 等工具重排文本。                 |

### 主题与系统集成

| 编号 | 功能                                                                        | 操作与适用条件                                                                                                       |
| ---- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| A83  | [浅色与深色主题](https://support.typora.io/About-Themes/)                   | 切换内置主题、安装社区主题，为系统浅色和深色模式分别指定外观。                                                       |
| A84  | [自定义 CSS](https://support.typora.io/Add-Custom-CSS/)                     | 用 `base.user.css` 调整全部主题，或仅覆盖某个主题。可改字体、行距、版心宽度和代码样式。                              |
| A85  | [标题自动编号](https://support.typora.io/Auto-Numbering/)                   | 1.x 可用 CSS 为标题、目录和大纲显示序号。编号属于显示样式，不写进 Markdown。                                         |
| A86  | [快捷键定制](https://support.typora.io/Shortcut-Keys/)                      | macOS 通过系统应用快捷键设置，Windows 和 Linux 通过高级配置映射菜单命令。                                            |
| A87  | [界面语言](https://support.typora.io/Languages-Support/)                    | 可切换简体中文、繁体中文、英文等界面语言。                                                                           |
| A88  | [终端启动](https://support.typora.io/Use-Typora-From-Shell-or-cmd/)         | 从终端打开文件或目录。Windows 和 Linux 还可用[启动参数](https://support.typora.io/Launch-Arguments/)新建或重开文件。 |
| A89  | [Windows 集成](https://support.typora.io/Typora-on-Windows/)                | 支持任务栏最近项目、资源管理器右键新建 Markdown、窗口置顶和选择 LF 或 CRLF。                                         |
| A90  | [macOS 集成](https://support.typora.io/Typora-on-macOS/)                    | 支持系统共享、词典查询、文本替换和连续互通相机。                                                                     |
| A91  | [开发工具集成](https://support.typora.io/Open-in-Typora-VS-Code-Extension/) | 安装官方 Open in Typora 扩展后，可从 VS Code 或 Cursor 的右键菜单打开 Markdown 文档。                                |

## 2.0 Beta 新增与变化

以下选取 [2.0 官方文档](https://docs.typora.io/)和[截至 Beta 5 的更新记录](https://docs.typora.io/changelogs)中相较 1.x 新增或有明显变化的功能。测试版后续可能调整。

### 多文档与导航

| 编号 | 功能                                                       | 操作与适用条件                                                                                     |
| ---- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| B01  | [跨平台标签页](https://docs.typora.io/guide/tabs)          | 在同一窗口打开多篇文档，拖动排序或移到新窗口，也能重新打开刚关闭的标签。                           |
| B02  | [多列分栏](https://docs.typora.io/guide/split-view)        | 在同一标签内并排查看文稿、网页、PDF 或媒体文件，拖动分隔线调整宽度。                               |
| B03  | [会话恢复](https://docs.typora.io/changelogs)              | 重启后恢复窗口、标签页、分栏、侧栏目录和滚动位置。网页标签不会随重启恢复。                         |
| B04  | [命令与插入](https://docs.typora.io/guide/getting-started) | 用命令面板搜索操作，在正文输入 `/` 插入表格、代码、公式、图表或片段。                              |
| B05  | [详情面板](https://docs.typora.io/guide/detail-panel)      | 集中查看文档信息、大纲、附件、引用和拼写问题。可从附件定位正文中的使用位置，拖动大纲标题移动整节。 |
| B06  | [Wiki 链接](https://docs.typora.io/guide/links)            | 用 `[[页面]]` 跳转笔记，`![[笔记]]` 嵌入文档卡片，也可嵌入图片。                                   |

### 写作与审阅

| 编号 | 功能                                                              | 操作与适用条件                                                                                        |
| ---- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| B07  | [Flow 与 Zen 模式](https://docs.typora.io/guide/writing-modes)    | Flow 只允许向前输入，暂时限制删除和撤销。Zen 隐藏周边界面，可联动专注、打字机或全屏。                 |
| B08  | [Vim 键位](https://docs.typora.io/guide/editing)                  | 在渲染视图和源码视图中使用普通、插入和可视模式。                                                      |
| B09  | [中文排版](https://docs.typora.io/guide/editing)                  | 系统或界面语言为中文时，可开启中文括号配对、中西文间自动加空格、全角标点识别。                        |
| B10  | [模板与片段](https://docs.typora.io/guide/templates-and-snippets) | 新文档套用模板，输入时展开片段，支持变量、可跳转的占位符和快捷键。                                    |
| B11  | [文本转换](https://docs.typora.io/changelogs)                     | 批量转换大小写、全半角、整理空格和排序文本行，保留链接地址、公式与 Markdown 标记。                    |
| B12  | [标题编号写入正文](https://docs.typora.io/guide/writing-modes)    | 开启后直接把编号写入 Markdown，增删或移动标题时自动更新。                                             |
| B13  | [修订与批注](https://docs.typora.io/guide/detail-panel)           | 启用 CriticMarkup 后，可在审阅面板查看增删、替换和批注，逐条或批量接受或拒绝修改。                    |
| B14  | [文献引用](https://docs.typora.io/guide/citations)                | 通过 `@` 插入 Pandoc 风格引用并生成参考文献。直接检索 Zotero 条目需运行 Zotero 并安装 Better BibTeX。 |
| B15  | [交叉引用](https://docs.typora.io/guide/citations)                | 给图、表、公式和章节加标识符，再在正文按标识符引用，例如 `@fig:plot`。                                |

### AI、同步与扩展

> ⏸ **暂不纳入当前范围（2026-12-20）**：以下 B16–B24 共 9 项仅作资料保留，不参与当前对照口径与排序，原文未删除。

| 编号 | 功能                                                      | 操作与适用条件                                                                                           |
| ---- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| B16  | [AI 对话与改稿](https://docs.typora.io/guide/ai)          | 先接入自己的在线模型、本地模型或已安装的编码助手。可围绕文稿提问、翻译、润色、续写，按段预览和接受改动。 |
| B17  | [外部智能体](https://docs.typora.io/guide/agents)         | 通过命令行或 MCP 让外部智能体读取已打开的文档、提出修改。                                                |
| B18  | [文件夹同步](https://docs.typora.io/guide/folder-sync)    | 可直接配置 WebDAV 或 OneDrive。Dropbox、Google Drive 需装同步扩展。支持处理冲突并保留恢复副本。          |
| B19  | [历史差异](https://docs.typora.io/guide/detail-panel)     | 在 Git 仓库中对比文件的历史提交。macOS 还可读取时间机器版本，恢复时另存副本。                            |
| B20  | [Git 提交与推送](https://docs.typora.io/guide/publish)    | 安装 Git 后，可在仓库内勾选待提交的改动，填写提交说明并推送。                                            |
| B21  | [博客发布](https://docs.typora.io/guide/publish)          | 通过发布扩展连接 WordPress 等站点，发布文章或更新已发布的内容。                                          |
| B22  | [命令行批处理](https://docs.typora.io/guide/command-line) | 通过 `typora` 命令导入、导出、格式化或发布，支持递归导出目录。                                           |
| B23  | [扩展商店](https://docs.typora.io/guide/extensions)       | 按需安装或开发扩展，增加查看器、宏、语言包、图床和发布服务等。安装时可查看所需权限。                     |
| B24  | [图表扩展](https://docs.typora.io/guide/diagrams)         | 通过扩展增加 PlantUML、Graphviz、D2 等图表渲染器。                                                       |
