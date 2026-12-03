# opencode-desktop-prompt-enhancer — Rune

[English](README.md) | **简体中文**

OpenCode **Rune**（原生 Rust 桌面客户端）插件：用**当前模型**把会话输入框里的
粗糙草稿改写成更清晰、可执行的提示词。

本插件完整移植自 Electron 桌面插件
[opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
（v0.3.1）。它使用插件契约 1.14 新增的输入框读写 API
（`Composer:Text` / `Composer:SetText`），目标契约为 **1.15**。

## 截图

**1. 启用插件** —— Rune 首次发现插件（或插件文件变化后）会请求信任，点击 **Enable**：

![启用插件](docs/images/trust-dialog.png)

**2. 写草稿** —— 在会话输入框里输入粗糙草稿，上方的 **增强** 和 **撤销** pill：

![草稿与 pill](docs/images/composer-pills.png)

**3. 增强** —— 点击 **增强**（或执行 `/enhance`），草稿被原地改写为四段结构，
成功 toast 带 **撤销** 按钮：

![增强结果](docs/images/enhanced.png)

**4. 撤销** —— 点击 **撤销**（或 toast 按钮，或 `/enhance-undo`）恢复原草稿：

![撤销](docs/images/undo.png)

## 功能

- **增强**：`/enhance` 命令或输入框上方的 **Enhance / 增强** pill。
  - 读取当前草稿（纯文本），用**当前模型**（含 variant）生成增强版本。
  - **自动替换**：结果直接写回输入框，不弹预览/确认框。后悔了？点 toast 里的
    **撤销**、**撤销** pill，或执行 `/enhance-undo`。
  - **结构化输出**：结果固定为四段——`## Goal` / `## Context` /
    `## Constraints` / `## Output Requirements`。
  - **会话绑定**：增强过程绑定发起时的会话。若中途切换会话，结果会暂存，等你
    回到原会话时再写入；绝不会写进别的会话草稿。
  - 替换成功后 toast 带 **撤销** 按钮；`/enhance-undo` 或 **撤销** pill 恢复
    最近一次增强前的文本。
- **语言控制**：`/enhance-lang auto|zh|en` 选择改写语言——`auto` 跟随草稿
  主要语言（默认），`zh` 强制简体中文，`en` 强制英文。选择会持久化。
- **错误提示**：失败时显示具体原因（HTTP 状态、服务端错误或网络错误），不静默
  失败。
- 空草稿 → 温和提示（非错误）；无当前模型或结果为空 → toast 提示，草稿不变。
  生成期间命令禁用。
- **绝不自动发送**——发送由你决定。

## 要求

- OpenCode **Rune** 桌面客户端，插件契约 **1.15**（输入框读写 API 需要 1.14+）。
- OpenCode 服务端需提供 `POST /api/experimental/generate/text`。

## 安装

### 方式一：用户插件目录（推荐）

把本文件夹复制到 Rune 的用户插件目录：

```text
%APPDATA%\rune-opencode\plugins\prompt-enhancer\
  plugin.toml
  init.js
  locales\en.json
  locales\zh.json
```

Windows 完整路径通常是：

```text
C:\Users\<你>\AppData\Roaming\rune-opencode\plugins\prompt-enhancer
```

重启 Rune。首次启动第三方插件会弹出一次性信任确认，选择 **Enable**。之后插件
会出现在 Settings → Plugins。

> 注意：Rune 桌面端的数据目录是 `%APPDATA%\rune-opencode`，不是 OpenCode CLI
> 的数据目录（`~/.local/share/opencode`）。

### 方式二：开发目录

用 `--plugin-dir` 指向本文件夹启动 Rune。Dev 插件不需要信任确认：

```sh
opencode-desktop --plugin-dir "C:\path\to\opencode-desktop-prompt-enhancer - rune"
```

加 `--plugin-hot` 可在保存时热重载。

## 工作原理

插件由一个 Luau 窗口半区（`init.js`）和两个语言目录组成。执行 `/enhance` 时：

1. `Composer:Text()` 读取草稿；为空则提示。
2. `Composer:Model()` 获取当前模型（id、provider、variant）。
3. `Server:RequestAsync("POST", "/api/experimental/generate/text")` 用固定结构化
   提示词改写草稿（与 Electron 版完全一致）。Rune 返回的载荷包在
   `{ data = { text } }` 中；插件也兼容裸的 `{ text }` 响应。
4. 会话守卫比较请求前后的 routed session。若已切换，结果暂存，并通过
   `Sessions.RoutedChanged` 在返回时送达。
5. `Composer:SetText()` 写回结果；成功 toast 提供 **撤销**，再次通过
   `Composer:SetText()` 恢复原文。

完整 Electron → Rune API 映射和跨会话送达设计见
[docs/MIGRATION.md](docs/MIGRATION.md)。

## 许可证

MIT——见 [LICENSE](LICENSE)。
