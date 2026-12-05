# opencode-desktop-prompt-enhancer — Rune

[English](README.md) | [简体中文](README.zh.md) | **日本語** | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md)

OpenCode **Rune**（ネイティブ Rust デスクトップクライアント）のプラグインです。セッションの composer にある粗い下書きを、**現在のモデル**でより明確で実行可能なプロンプトに書き換えます。

Electron デスクトッププラグイン
[opencode-desktop-prompt-enhancer](https://github.com/leotse28/opencode-desktop-prompt-enhancer)
を Rune のデスクトッププラグインシステム向けに JavaScript へ移植したものです。プラグイン契約 1.14 で追加された composer の下書き API（`Composer:Text` / `Composer:SetText`）を使用し、契約 **1.15** を対象としています。

## スクリーンショット

**1. プラグインを有効化** — Rune が初めてプラグインを検出したとき（またはファイルが変更された後）、信頼の確認が表示されます。**Enable** をクリックします:

![プラグインを有効化](docs/images/trust-dialog.png)

**2. 下書きを書く** — セッションの composer に粗い下書きを入力します。上部に **Enhance**、**Enhance 2**、**Undo** のピルが表示されます:

![下書きとピル](docs/images/composer-pills.png)

**3. 強化** — **Enhance** をクリックします（または `/enhance` を実行）。下書きはその場で構造化プロンプトに書き換えられ、成功トーストに **Undo** が表示されます:

![強化後](docs/images/enhanced.png)

**4. 元に戻す** — **Undo**（またはトーストのボタン、`/enhance-undo`）をクリックして元の下書きに戻します:

![元に戻す](docs/images/undo.png)

## 機能

- **2 種類の書き換えスタイル**:
  - **Enhance**（`/enhance`、**Enhance** ピル）: 下書きを 4 セクションのプロンプトにします — `## Goal` / `## Context` / `## Constraints` / `## Output Requirements`。
  - **Enhance 2**（`/enhance2`、**Enhance 2** ピル）: 下書きをガイド付きプロンプトにします — `## Goal` / `## Context` / `## Done Looks Like` / `## Avoid` / `## Check Your Work` — 最後に、対象エージェントが開始前に最大 5 つの確認質問をするよう指示します。
- **現在のモデル**: 書き換えには composer で選択中のモデル（variant を含む）を使用します。初回使用時はモデルカタログの読み込み中であることがあり、プラグインはカタログが揃うまで待機し、拒否されたリクエストを再試行します。
- **自動置換**: 結果はそのまま composer に書き込まれます — プレビューや確認ダイアログはありません。後悔したら、トーストの **Undo**、**Undo** ピル、または `/enhance-undo`（セッションごとに直近 1 回）を使います。
- **セッションへの紐付け**: 実行は開始したセッションに紐付きます。実行中にセッションを切り替えると結果は保留され、元のセッションに戻ったときに届けられます。別セッションの下書きに書き込まれることはありません。
- **言語の制御**: `/enhance-lang auto|zh|en` で書き換え後のプロンプトの言語を選びます — `auto` は下書きの主要言語に従い（既定）、`zh` は簡体字中国語、`en` は英語を強制します。選択は保存されます。
- **エラー報告**: 失敗時は具体的な理由を表示します — サーバーエラーはそのまま、接続レベルのエラー（タイムアウト、リセット、DNS 失敗）は平易な原因とし、生のエラーは詳細として保持します。
- 下書きが空 → 案内トースト（エラーではありません）。現在のモデルがない、または結果が空 → トーストを表示し、下書きは変更しません。生成中は両方のコマンドが無効になります。
- **自動送信はしません** — 送信は利用者が行います。

## 動作要件

- プラグイン契約 **1.15** の OpenCode **Rune** デスクトップクライアント（composer の下書き API には 1.14 以上が必要）。
- OpenCode サーバーが `POST /api/experimental/generate/text` を公開していること。

## インストール

### 方法 1: ユーザープラグインフォルダ（推奨）

このフォルダを Rune のユーザープラグインディレクトリにコピーします:

```text
%APPDATA%\rune-opencode\plugins\prompt-enhancer\
  plugin.toml
  init.js
  locales\en.json
  locales\zh.json
```

Windows での完全なパスは通常次のとおりです:

```text
C:\Users\<you>\AppData\Roaming\rune-opencode\plugins\prompt-enhancer
```

Rune を再起動します。初回起動時にサードパーティ製プラグインの信頼確認が 1 回表示されるので、**Enable** を選択します。その後、プラグインは Settings → Plugins に表示されます。

> 注意: Rune のデスクトップデータディレクトリは `%APPDATA%\rune-opencode` です。OpenCode CLI のデータディレクトリ（`~/.local/share/opencode`）ではありません。

### 方法 2: 開発フォルダ

`--plugin-dir` でこのフォルダを指定して Rune を起動します。開発用プラグインは信頼確認なしで読み込まれます:

```sh
opencode-desktop --plugin-dir "C:\path\to\opencode-desktop-prompt-enhancer - rune"
```

`--plugin-hot` を追加すると保存時に再読み込みします。

## 仕組み

プラグインは 1 つの JavaScript window half（`init.js`）と 2 つのメッセージカタログで構成されます。**Enhance** / **Enhance 2** を押すと:

1. `Composer:Text()` が下書きを読み取ります。空 → 案内トースト。
2. `Composer:Model()` が現在のモデル（id、provider、variant）を解決します。カタログの読み込み中は待機し、セッションレコードのモデルを検証済みのフォールバックとして使用します。
3. `Server:RequestAsync("POST", "/api/experimental/generate/text")` が、選択したスタイルの固定構造化プロンプトで下書きを書き換えます。Rune はペイロードを `{ data = { text } }` として返し、プラグインは裸の `{ text }` 応答も受け付けます。"Model not found" が返った場合は、サーバーのカタログが安定するまで数回再試行します。
4. セッションガードが呼び出し前後のルーティング先セッションを比較します。変わっていれば結果を保留し、戻ったときに `Sessions.RoutedChanged` 経由で届けます。
5. `Composer:SetText()` が結果を書き戻します。書き込みを確認してから成功トーストを表示し、トーストの **Undo** が保存した原文を再び `Composer:SetText()` で復元します。

Electron → Rune の API 対応表とセッション間受け渡しの設計は [docs/MIGRATION.md](docs/MIGRATION.md) を参照してください。

## ライセンス

MIT — [LICENSE](LICENSE) を参照してください。