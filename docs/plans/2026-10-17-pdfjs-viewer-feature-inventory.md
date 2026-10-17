# pdf.js viewer 功能清单与归属判定（Universal Viewer 路线图）

日期：2026-10-17。依据：vendored pdf.js 模板（`packages/document-viewer/src/viewer_template.js`，287 个 `data-dom-id`）+ 既有架构（engine-core 契约 / @document-kits/shell / 双通路）。

目的：把 pdf.js 默认 viewer 的功能面**穷举归并**，每个功能给出明确归属，替代"凭感觉挑功能"。此后 engine 通路的每个增量都从本清单取项。

## 判定规则（每项必经的顺序）

1. 跨格式抽象是否存在？（canvas 与 DOM 两个世界的语义能否统一）
2. 存在 → 设计契约扩展（可选方法 + capability，照 `goToRef`/`setZoom` 的先例）
3. 不存在 → 判 app 通路专属或不接
4. 接入的每项 = 引擎侧实现 + capability 声明 + 壳层一个自包含模块 + E2E

## A. 已接（v1/v2，engine 通路在用）

| 功能                                      | 契约                                 | 壳层模块               |
| ----------------------------------------- | ------------------------------------ | ---------------------- |
| 位置显示/进度（页码、§N·%、进度条）       | `getPosition` + `on("relocate")`     | chrome.js              |
| 翻页（按钮 + ←/→/PgUp/PgDn/Space）        | `next`/`prev`                        | shell.js / keyboard.js |
| 跳转（页码/百分比）                       | `goTo(Location)`                     | shell.js               |
| 缩放（乘数，stable=scale/reflowing=字号） | `setZoom`/`getZoom` + `zoom`         | shell.js               |
| 目录侧栏（含外部链接）                    | `getOutline` + `goToRef` + `outline` | outline.js             |
| 主题（system/light/dark，chrome-only）    | —（壳层自有）                        | theme.js               |
| 标题                                      | `getMetadata`                        | chrome.js              |
| 错误通道                                  | `on("error")`                        | 全层                   |

## B. 跨格式公共核心（下一批候选，按价值排序）

| 功能              | pdf.js 侧                                 | 缺口                                                                                                | 备注                                                                             |
| ----------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **查找**          | findbar（大小写/整词/变音符/全高亮/计数） | 契约大头：需要 `search(query) → 结果流 + 高亮锚点 + 滚动定位`。`getTextContent` 已有但没有定位/高亮 | EPUB 侧 foliate 有 overlayer 先例；PDF 侧 text layer。**最值钱也最重，单独一批** |
| **文档属性**      | documentProperties 对话框（9 字段）       | `EngineMetadata` 扩展：subject/keywords/creator/producer/dates/pageSize(可选)                       | 两格式都有元数据，纯数据无几何——便宜                                             |
| **位置持久化**    | viewBookmark（hash）/ ViewHistory         | 壳层可选 save/restore hook（宿主演示已有手工版）                                                    | `Location.docId` 已备好；EPUB 原生占优（CFI）                                    |
| **首/末页**       | firstPage/lastPage                        | `goTo` 边界语义统一（stable: page 1/N；reflowing: sectionIndex 首末）                               | 小；需先解决 N（页数/章节数不在契约）                                            |
| **全屏/演示模式** | presentationMode                          | 壳层 Fullscreen API，引擎无关                                                                       | 中；EPUB 同样受益                                                                |
| **打开/下载**     | openFile/download                         | 宿主职责（demo 已示范 open）；download 可由壳层对源 URL 做                                          | 或明判"不接，宿主事"                                                             |
| **密码**          | passwordDialog                            | `on("password", callback)` 事件或 open 选项                                                         | 低频；engine-core 错误通道旁扩展                                                 |

## C. capability 门控、可后补（PDF 语义为主，EPUB 缺席或语义不同）

| 功能                                 | 门控                             | 说明                                       |
| ------------------------------------ | -------------------------------- | ------------------------------------------ |
| 旋转                                 | `address === "spatial"`          | reflowing 文本无旋转意义                   |
| 双页 spread（odd/even/none）         | `pagination === "stable"`        | EPUB 的"双栏"是 CSS columns，引擎内部事    |
| 滚动模式（vertical/wrapped/page）    | `pagination === "stable"`        | 同上                                       |
| 缩放预设（page-fit/page-width/auto） | `zoom` + `delivery === "canvas"` | 预设是几何概念；reflowing 只有字号         |
| 光标工具（hand/select）              | 低优先                           | 交互细节，两 delivery 都可实现             |
| 缩略图                               | `delivery === "canvas"`          | 位图渲染 vs 章节封面，语义不同——**或判 D** |

## D. app 通路专属（engine 通路不接，至少远期）

| 功能                                                                             | 不接的理由                                                                                                              |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 批注编辑全家（highlight/freeText/ink/stamp/signature/comments sidebar/undo bar） | 锚定模型根本不同（PDF 页坐标 vs CFI）；`annotationEditing: false` 是诚实的。**接它=先设计跨格式批注锚定契约，独立立项** |
| 打印                                                                             | canvas 位图打印与 DOM 打印两条管线；宿主可用浏览器打印兜底                                                              |
| altText / AI 设置                                                                | PDF 图像结构专属                                                                                                        |
| attachments / layers 视图                                                        | PDF 结构专属                                                                                                            |
| viewsManager（多文档管理器）                                                     | 上游最新实验特性，漂移大，观望                                                                                          |

## E. 已被我们替代/超越的

| pdf.js 的做法         | 我们的对应                           |
| --------------------- | ------------------------------------ |
| 100+ 字符串事件总线   | 2 个契约事件（error/relocate）       |
| 三处 UI 状态互相同步  | 引擎单一事实源                       |
| viewer.css 主题硬编码 | `--dk-shell-*` token（开放 palette） |
| app=chrome god object | 壳层 presentation-only 模块          |

## 体量核对

287 个 DOM id → ~30 个功能 → **A 已接 8 项；B 候选 7 项（查找占一半工作量）；C 可后补 6 项；D 不接 5 类；E 架构性替代 4 处**。engine 通路不需要也不应该追平 D 的部分——那是 app 通路（pdf.js 原生 UI 完整保留）存在的意义。

## 下一步建议批次

1. **B-文档属性 + B-首末页 + B-位置持久化**（小、纯数据、一次批）
2. **B-全屏**（独立小批）
3. **B-查找**（契约设计先行，单独一批，最大单项）
4. C 类按需零取
