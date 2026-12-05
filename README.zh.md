# opencode-desktop-prompt-enhancer — Rune

[English](README.md) | **简体中文** | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md)

OpenCode **Rune**（原生 Rust 桌面客户端）插件：把会话输入框里的粗糙草稿，用**当前模型**改写成更清晰、更可执行的提示词。

Electron 桌面插件
[opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
的 JavaScript 移植版，面向 Rune 桌面插件系统。使用插件契约 1.14 新增的输入框草稿 API（`Composer:Text` / `Composer:SetText`），目标契约 **1.15**。

## 截图

**1. 启用插件**——Rune 第一次发现插件（或插件文件变化后）会请求信任，点击 **Enable**：

![启用插件](docs/images/trust-dialog.png)

**2. 写草稿**——在会话输入框里写一段粗糙草稿。上方有 **Enhance**、**Enhance 2** 和 **Undo** 按钮：

![草稿与按钮](docs/images/composer-pills.png)

**3. 增强**——点击 **Enhance**（或运行 `/enhance`）。草稿被原地改写成结构化提示词，成功提示带 **Undo**：

![已增强](docs/images/enhanced.png)

**4. 撤销**——点击 **Undo**（或提示按钮，或 `/enhance-undo`）恢复原草稿：

![撤销](docs/images/undo.png)

## 功能

- **两种改写风格**：
  - **Enhance**（`/enhance`，**Enhance** 按钮）：草稿变成四节结构——`## Goal` / `## Context` / `## Constraints` / `## Output Requirements`。
  - **Enhance 2**（`/enhance2`，**Enhance 2** 按钮）：草稿变成引导式结构——`## Goal` / `## Context` / `## Done Looks Like` / `## Avoid` / `## Check Your Work`——末尾带一条指令，让执行该提示词的 agent 开工前先提出最多 5 个澄清问题。
- **当前模型**：改写使用输入框当前选中的模型（含 variant）。首次使用时模型目录可能仍在加载，插件会等待目录就绪，被拒绝的请求会自动重试而不是直接失败。
- **自动替换**：结果直接写回输入框——没有预览/确认对话框。后悔了？用提示里的 **Undo**、**Undo** 按钮或 `/enhance-undo`（每个会话恢复最近一次增强）。
- **会话绑定**：一次增强绑定它开始的那个会话。运行期间切换会话，结果会被暂存，切回原会话时自动送达；绝不会写进别的会话的草稿。
- **语言控制**：`/enhance-lang auto|zh|en` 选择改写结果的语言——`auto` 跟随草稿的主要语言（默认），`zh` 强制简体中文，`en` 强制英文。选择会被记住。
- **错误报告**：失败时显示具体原因——服务器错误原样展示；连接层错误（超时、连接重置、DNS 失败）用通俗语言说明原因，原始错误保留在详情里。
- 空草稿 → 引导提示（不是错误）；无当前模型或空结果 → 提示，草稿不动。生成期间两个命令都禁用。
- **绝不自动发送**——发送始终由你决定。

## 要求

- OpenCode **Rune** 桌面客户端，插件契约 **1.15**（输入框草稿 API 需要 1.14 或更新）。
- OpenCode 服务器需提供 `POST /api/experimental/generate/text`。

## 安装

### 方式一：用户插件目录（推荐）

把本目录复制到 Rune 的用户插件目录：

```text
%APPDATA%\rune-opencode\plugins\prompt-enhancer\
  plugin.toml
  init.js
  locales\en.json
  locales\zh.json
```

Windows 上的完整路径通常是：

```text
C:\Users\<你>\AppData\Roaming\rune-opencode\plugins\prompt-enhancer
```

重启 Rune。首次启动会出现一次性的第三方插件信任提示，选择 **Enable**。插件随后出现在 设置 → Plugins 中。

> 注意：Rune 的桌面数据目录是 `%APPDATA%\rune-opencode`，不是 OpenCode CLI 的数据目录（`~/.local/share/opencode`）。

### 方式二：开发目录

用 `--plugin-dir` 指向本目录启动 Rune。开发插件加载时不需要信任提示：

```sh
opencode-desktop --plugin-dir "C:\path\to\opencode-desktop-prompt-enhancer - rune"
```

加 `--plugin-hot` 可在保存时热重载。

## 工作原理

插件是一个 JavaScript window half（`init.js`）加两个语言目录。点击 **Enhance** / **Enhance 2** 时：

1. `Composer:Text()` 读取草稿；为空 → 引导提示。
2. `Composer:Model()` 解析当前模型（id、provider、variant）；目录仍在加载时插件会等待，会话记录的模型作为经过校验的回退。
3. `Server:RequestAsync("POST", "/api/experimental/generate/text")` 以所选风格的固定结构化提示词改写草稿。Rune 把载荷包装为 `{ data = { text } }`；插件也接受裸 `{ text }` 响应。收到 "Model not found" 时会在服务器目录稳定前重试几次。
4. 会话守卫比较调用前后的路由会话。若发生变化，结果被暂存，切回时经 `Sessions.RoutedChanged` 送达。
5. `Composer:SetText()` 写回结果；写入经确认后才显示成功提示，提示带 **Undo**，再次经 `Composer:SetText()` 恢复保存的原文。

Electron → Rune 的完整 API 映射与跨会话送达设计见 [docs/MIGRATION.md](docs/MIGRATION.md)。

## 许可证

MIT——见 [LICENSE](LICENSE)。
