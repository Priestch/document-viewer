# PdfJsKit 外观层移植记录

日期：2026-10-17。决策背景见会话与功能清单（`2026-10-17-pdfjs-viewer-feature-inventory.md`）：PDF 外观采用 PdfJsKit 的视觉层，只移植不依赖（不引 npm 包、不 fork 其补丁模板），vendored pdf.js 与 `pnpm pdfjs:upgrade` 管线完整保留。

## 来源与许可

- 上游：<https://github.com/GleamTech/PdfJsKit>（main 分支 `dist/pdfjskit/`）
- CSS + 图标：Apache-2.0（`src/assets/pdfjskit/LICENSE-PDFJSKIT`）
- InterVariable 字体：SIL OFL 1.1（`LICENSE-INTER.txt`，取自 google/fonts 镜像——上游未随附）

## 落位

`packages/document-viewer/src/assets/pdfjskit/`：`theme.css`（33KB，改写后）、`icons/`（48 个引用到的 SVG）、`fonts/inter/InterVariable.woff2`（345KB）、双 LICENSE。

重新 vendoring：`node bin/vendor-pdfjskit.mjs`（curl 直连短超时 → 代理回退；自带自检：零 `:root`、恰 1 个 `@font-face`、所有 url 目标存在）。**不要手改 theme.css**。

## 改写表（vendor 脚本内实现，编号对应）

| #   | 上游形态                                   | vendored 形态                                                              | 理由                                                                                                                                         |
| --- | ------------------------------------------ | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `:root{…}` 基础块                          | `.viewer-skin{…}`；删 `border/box-sizing/overflow`，**保留** font 三长属性 | 作用域到模板根（`viewer_template.js` 两分支都加 `viewer-skin`）；html 框架语义不适用；字体长属性需在拼接顺序上胜过 shell.css 的 `font:` 简写 |
| 2   | `:root.ui-icons{…}`                        | 并入 `.viewer-skin`                                                        | 图标对我们非可选                                                                                                                             |
| 3   | `slate`/`white`/`is-light`/`is-dark` 块    | 删                                                                         | 调色板权威是 `--dk-shell-*`（reader_shell.css 桥接，随 `data-dk-theme` 翻转）；深色 `color-scheme` 由 shell.css 已有块设置                   |
| 4   | `ui-sizing-lg` 块 + 因此清空的 media query | 删                                                                         | 未用的尺寸变体                                                                                                                               |
| 5   | `#foo` 选择器                              | `:is(#foo, [data-dom-id="foo"])`                                           | 复用 `bin/transform-css.js`（已通用化为 `rewriteCss(css, domIds)`），特异性 (1,0,0) 保持；其 fork 专属 id 原样保留（死规则）                 |
| 6   | `url(../../icons/…)`                       | `url(icons/…)`                                                             | 终稿相对 `dist/generic/web/` 解析                                                                                                            |
| 7   | 38 个 `@font-face`                         | 仅正体 InterVariable（100-900，swap）                                      | 静态 36 face 是 6-10 倍载荷零视觉收益；InterDisplay 无人引用；斜体 pdf.js UI 不用                                                            |

## 管线

`overrideStyle` 拼接顺序：`viewer.css` → `shell.css` → `pdfjskit/theme.css` → `reader_shell.css`（我们的覆盖永远最后赢）。`copyPdfJsKitAssets` 把 icons/fonts/LICENSE 拷进 `dist/generic/web/` 并清掉历史上的 `images/ui-icons/` 孤儿（构建不清 dist）。

`reader_shell.css` 的调色板桥为此加宽：doorhanger/dialog/field/treeitem 系 pdf.js 变量全部映射 `--dk-shell-*`——深色主题下的弹窗/下拉不再跟 OS 走。

## 镜像对比与调色板对齐（2026-10-17 二轮）

`/#/skin-compare`（bare 路由，demos 侧栏自动收起）跑原版 dist ⟷ 移植版的
全宽叠加对比（可拖分割线）。从原版**运行中的 DOM** 量得的真实值（不是猜的）：

| 量           | 原版                                       | 移植版            |
| ------------ | ------------------------------------------ | ----------------- |
| 工具栏高     | 37px（button 32 + 2×2 padding + 1 border） | 38px              |
| 工具栏底色   | `#f9f9fa`                                  | `#f9f9fa`（一致） |
| 画布（浅色） | `#d4d4d7`（中灰，**非近白**）              | `#d4d4d7`（一致） |
| 画布（深色） | `#2a2a2e`                                  | `#2a2a2e`（一致） |
| 按钮         | 32×32 / padding 8                          | 同主题度量        |

一轮分析器误报"原版近白画布"曾把我带偏（`#f8f8f8`）——以 DOM 实测为准。
查找按钮已移到工具栏右侧（`reader_shell.js` 的模板手术层），对齐原版布局。

## 载荷与退出

新增 ≈ 345KB 字体（一次性缓存，swap）+ 图标（Phase B 裁后 ~60KB）+ 33KB CSS。宿主一行 `--font-family: system-ui, sans-serif` 即退回系统栈不下载字体的说法不对——@font-face 仍会按需加载，但 UI 立即用系统栈渲染；彻底不加载可在宿主侧去掉对 fonts 的引用（未来如需可提供 no-font 构建）。

## 图标保留判据（Phase B）

图标留存 ⇔ 其 CSS 变量被 `src/assets/viewer.css`（上游 `mask-image: var(--*-icon)`）消费且在 theme.css 声明。6 个无消费变量（fork 专属功能：sidebarToggle/errorDialog/preparingDialog/fullScreen/rotateSingle/download-original）在 Phase B 删除；上游 `url(images/…)` 兜底仍在。
