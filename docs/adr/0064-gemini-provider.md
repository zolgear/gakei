# ADR-0064: Gemini(Nano Banana 3)をプロバイダーに加える

**Status:** Proposed
**Date:** 2026-12-12

## Context

2026-12-08 に、Google が画像のモデル Nano Banana 3(モデル ID `gemini-nano-banana-3`)を出した。Gemini API の有料枠(Google AI Studio の API キー)と、Gemini for business(Google Cloud のプロジェクト。`location="global"` だけ)で使える。画像の生成に無料枠は無い。計画は Issue #251 にまとめた。

今の GAKEI は、外部の画像の API として OpenAI だけを使う(ほかは手元の ComfyUI と SD WebUI。ADR-0013、ADR-0038)。ADR-0001 は「他プロバイダー対応」を非ゴール(Phase 3)にしているので、この ADR はそれを改める。

使えるもの(2026-12-12 に、公式の発表、開発者向けガイド、`google-genai` 3.9.0 の型で確かめた):

- 呼び方は2つある。新しい Interactions API(`client.interactions.create`)と、これまでの `generateContent`(`client.models.generate_content`)。ガイドの新しい機能(SVG、レイヤー)は Interactions 側に書かれている。
- `generateContent` の `ImageConfig`: `aspect_ratio`(1:1、2:3、3:2、3:4、4:3、4:5、5:4、9:16、16:9、21:9、1:4、4:1、1:8、8:1)、`image_size`(`512` / `1K` / `2K` / `4K` / `8K`。省くとモデルの既定)、`person_generation`(`ALLOW_ALL` / `ALLOW_ADULT` / `ALLOW_NONE`)。`output_mime_type` は「Gemini API では使えない」と型の説明にある。
- 考える量: `ThinkingConfig.thinking_level`(ガイドは `MINIMAL` / `MEDIUM`(既定) / `HIGH`)。
- 編集: 入力の画像を参照画像として複数渡せる(ガイドの例は6枚。上限は書かれていない)。マスク編集は、元の画像とマスク(白が編集する範囲)を組で渡す。
- 出力には SynthID の透かしと C2PA の Content Credentials が入る。

## Decision

### 1. 範囲

- プロバイダーの ID は `gemini`、表示名は「Gemini」。モデルは `gemini-nano-banana-3`(表示名「Nano Banana 3」)の1つ。
- **既定は無効。** 管理者が 設定 → Gemini で有効にする(4章)。OpenAI・ComfyUI・SD WebUI と同時に有効にでき、Run ごとに選ぶ(ADR-0013 2章)。系列はプロバイダーをまたいでつながる。
- 利用者向けには **実験的な機能** と示す。
- 接続先は **Gemini API(API キー)だけ** にする。Gemini for business(Google Cloud のプロジェクトとサービスアカウント)は、使う人が出てから別に決める。
- 段に分けて PR を出す(Issue #251)。この ADR と同じ PR に入れるのは段1。
  - **段1:** Generate と、参照画像の Edit。
  - **段2:** マスク編集と透過の背景。
  - **段3:** 参考価格。
  - **段4:** SVG、拡大、レイヤーへの分解(作るかどうかから)。

### 2. 呼び方: SDK の `generateContent`

- `google-genai`(Python 3.11 以上)の `client.aio.models.generate_content` を使う。
- Interactions API は使わない。SDK の Interactions の例外の型が非公開のモジュール(`_interactions_errors`)にしかなく、版を上げたときに壊れやすいため。`generateContent` は例外(`google.genai.errors.APIError`、`ClientError`、`ServerError`)と型が公開されている。段4で Interactions にしか無い機能を使うときに、改めて決める。
- `httpx` で REST を直接呼ぶ案は採らない(送る形を自分で保つことになる)。SDK で増える依存は `google-auth`、`tenacity` など6つで、軽い。

### 3. 段1のモデルとパラメーター

- **Generate:** プロンプトだけを送る。**Edit:** プロンプトと、入力の画像を位置の順に送る。入力の上限は 14 枚にする(公式の上限は未確認。実機で確かめて直す)。マスクは受けない(段2)。
- パラメーターは API の項目名と綴りのまま、`run.params` に保存する(ADR-0003)。指定の無い項目は送らない(モデルの既定に任せる)。
  - `image_size`: `512` / `1K` / `2K` / `4K`(既定の表示は 1K)。`8K` は拡大で料金も大きいので、参考価格(段3)を入れてから決める。
  - `aspect_ratio`: 上の14種。既定は無し(モデルが決める)。
  - `thinking_level`: `MINIMAL` / `MEDIUM` / `HIGH`(既定の表示は MEDIUM)。SDK の型にある `LOW` と `XHIGH` は、ガイドに無いので出さない。
  - `person_generation`: `ALLOW_ALL` / `ALLOW_ADULT` / `ALLOW_NONE`。既定は無し。
- 出力の形式(PNG か JPEG か)は選ばせない。Gemini API では指定できないため。保存は返った MIME のまま。
- **1回の実行で1枚。** GAKEI の枚数 `n` は持たない(capabilities の `n_min` = `n_max` = 1)。複数枚は繰り返し回数で作る(ADR-0042)。seed も持たない。途中経過の画像(`partial_images`)も無い。
- 応答の、考える途中の画像(`part.thought`)は出力にしない。文だけで画像が無い応答は失敗にし、その文(300字まで、キーの形の文字列は伏せる)をエラーの文言に入れる。
- `usage` には `usage_metadata` をそのまま残す。`provider_request_id` は `response_id`。
- エラーの区分は OpenAI に合わせる。429 は `rateLimited`、401・403 と「API key」を含む 400 は `authError`、タイムアウトと接続の失敗は `connectionError`、安全のための制限(プロンプトの `block_reason`、画像の `finish_reason` の `SAFETY` / `IMAGE_SAFETY` / `PROHIBITED_CONTENT` など)は `contentFilter`。それ以外は `providerError` で、API の文言を残し、キーの形の文字列だけを伏せる。
- 429 と 5xx は、SDK の再試行で3回まで送る。タイムアウトは `GEMINI_TIMEOUT_SECONDS`(既定 600 秒)。

### 4. 設定と API キー

- API キーは、環境変数 `GEMINI_API_KEY` と、画面で保存した値(`DATA_DIR/secrets.json` の `gemini_api_key`)。環境変数が優先し、その間は画面から変更・削除できない(OpenAI と同じ。ADR-0012、ADR-0017)。キーは応答・ログ・例外の文言に一部も出さない。
- 保存の前に、料金のかからない API(モデルの一覧)を1回呼んでキーを確かめる。無効なら保存しない。
- 有効・無効は `app_setting` の `gemini.enabled` に置く。一度も保存していなければ無効。キーを入れても、それだけでは有効にしない(外部に送ることと課金を、管理者が決めてから始めるため)。
- 有効・無効は再起動なしで反映する(登録簿と実行のレーン。ADR-0013 7章、ADR-0038 6章と同じ)。有効でもキーが無ければ、Run を作らずに 409 で断る(`availability`)。
- Gemini の Run が `queued` か `running` の間は、キーと有効・無効を変えさせない(409)。
- API は `/api/gemini/status`(GET。ログインした利用者)、`/api/gemini/key`(PUT・DELETE)、`/api/gemini/enabled`(PUT)。変更は管理者だけ。

### 5. 送り先とデータの扱い

- ADR-0001 は「日本国内」を前提にしているが、Gemini API の処理の場所は日本国内に限れない(Gemini for business も `global` だけ)。そのため、既定を無効にし、有効にするかを管理者が決める。設定の画面に、外部(Google)に送ること、課金されることを書く。
- 接続先の区分(ADR-0051 の `locality`)は外部(既定のまま。画面では変えさせない)。Mod の `target.host` は `generativelanguage.googleapis.com`。`ai.before_send` は今の runner をそのまま通る。
- 原本の保存先は `assets/gemini/{モデル}/...`(ADR-0026)。出力に入る SynthID と C2PA は、GAKEI は取り除かない(原本を変えない。ADR-0004)。
- テストは Gemini の API を呼ばない(SDK のクライアントを偽物に差し替える)。

## Options Considered

| 呼び方 | 評価 |
|---|---|
| A: SDK の `generateContent`(採用) | 例外と型が公開されていて安定。段1に要る項目はそろっている |
| B: SDK の Interactions API | 新しい機能はこちらにあるが、例外の型が非公開のモジュールにしかない |
| C: `httpx` で REST を直接 | 依存は増えないが、送る形と応答の解釈を自分で保つことになる |

| 有効にする方法 | 評価 |
|---|---|
| A: 管理者が画面で有効にする(採用) | 外部に送ることと課金を、管理者が決めてから始められる |
| B: キーがあれば有効 | 手順は1つ減るが、`.env` にキーを置いただけで外部に送り始める |

## Trade-off Analysis

段1は、Nano Banana 3 の目玉の一部(マスク編集、SVG、レイヤー)を含まない。その代わり、ADR と設定と実行の土台を小さく入れ、実機で上限やレート制限を確かめてから広げられる。`generateContent` を選んだので、段4で Interactions にしか無い機能が要れば、呼び方を変える(または併用する)判断が要る。

## Consequences

- ADR-0001 の非ゴール「他プロバイダー対応」に、Gemini(Nano Banana 3)を実験として対象にすることを書き足す。
- 依存に `google-genai` が加わる。
- `.env.example` に `GEMINI_API_KEY` と `GEMINI_TIMEOUT_SECONDS` が加わる(値は空)。
- 利用者のフォームに、プロバイダー「Gemini」と、そのパラメーターが加わる(capabilities から組み立てるので、フォームの専用の部品は無い)。

## Action Items

1. [x] プロバイダー(`app/providers/gemini.py`)と、設定(`app/domain/gemini_settings.py`、`app/api/gemini.py`)
2. [x] テスト(SDK を偽物に差し替える)
3. [x] 設定画面(日本語と英語)
4. [ ] 実機で確かめる(1K の範囲で): 参照画像の上限と超えたときのエラー、`person_generation` が Gemini API で効くか、レート制限、応答の `usage_metadata` の中身
5. [ ] 段2〜4(Issue #251)
