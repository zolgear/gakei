# 環境変数

[English](../configuration.md) | 日本語

GAKEI は環境変数、またはリポジトリ直下の `.env` から設定を読みます。通常は設定しなくても動きます。API キーは起動後の設定画面から登録できます。

`.env` を使う場合は、[`.env.example`](../../.env.example)(英語。日本語版は [`.env.example.ja`](../../.env.example.ja))をリポジトリ直下に `.env` としてコピーして編集します。`.env` はコミットしないでください。項目は「OpenAI」「保存先とサーバー」「ComfyUI」(SD WebUI も同じ区画)「認証」の4つの区画に分けてあり、`#KEY=value` の行は無効な設定(値は既定値)、`# 文章` の行は説明です。

## 優先順位

同じ項目を複数の場所で指定した場合は、上にあるものが優先されます。

1. 起動オプション(`--host`、`--port`、`--data-dir`)
2. 環境変数
3. `backend/.env`
4. リポジトリ直下の `.env`
5. 設定画面で保存した API キー / 接続先(Base URL)

`OPENAI_API_KEY` と `OPENAI_BASE_URL` は、設定画面で保存した値があっても環境変数(`.env` を含む)が常に優先されます(上の優先順位の5番目)。画面から変更・削除できるのは、環境変数が指定されていないときだけです。

次の項目は例外で、設定画面で保存すると、以降は画面の設定が環境変数より優先されます(環境変数は、画面で保存するまでの既定値として使います)。

- ComfyUI の接続先(`COMFYUI_URL`): 設定画面で一度でも接続または切り離しをしたとき。設定画面で「無効にする」を押したときは、`COMFYUI_URL` があっても無効のまま(URL は環境変数の値を見せます。「有効にする」で戻します)
- `MODERATION`: 設定 → OpenAI(`/settings/openai`)で変えて、ページ上部の「保存」を押したとき
- `COMFYUI_TIMEOUT_SECONDS`: 設定 → ComfyUI(`/settings/comfyui`)で変えて、ページ上部の「保存」を押したとき
- SD WebUI の接続先(`SDWEBUI_URL`): 設定画面で一度でも接続または切り離しをしたとき。設定画面で「無効にする」を押したときは、`SDWEBUI_URL` があっても無効のまま(URL は環境変数の値を見せます。「有効にする」で戻します)
- `SDWEBUI_TIMEOUT_SECONDS`: 設定 → SD WebUI(`/settings/sdwebui`)で変えて保存したとき

## 一覧

| 変数 | 既定 | 内容 |
|---|---|---|
| `OPENAI_API_KEY` | なし | OpenAI の API キー。設定画面で保存したキーより優先されます |
| `OPENAI_BASE_URL` | なし(OpenAI 本体) | OpenAI 互換 API(LiteLLM などのプロキシ)の接続先。通常 `/v1` まで含みます(例: `http://127.0.0.1:4000/v1`)。設定画面で保存した値より優先されます。ループバック以外への `http` を指定すると、起動時に警告を出します。接続先のモデル一覧に無いモデルは、モデルの選択肢から外れます(一覧を取得できない接続先では全部出ます)。一覧と合わないときは、管理者設定 → OpenAI の「モデル」で、出すモデルを選ぶか、一覧での絞り込みを切ります(ADR-0017 4章) |
| `DATA_DIR` | `./data` | 画像、画面で保存した API キー・接続先の保存先。`DATABASE_URL` 未指定時は SQLite のファイルもここに置きます。変える場合は絶対パスで書きます |
| `HOST` | `127.0.0.1` | 待ち受けるアドレス |
| `PORT` | `8000` | 待ち受けるポート |
| `ALLOWED_HOSTS` | 空 | 個人モード(認証なし)で受け付けるホスト名(カンマ区切り。大文字小文字は無視。例: `gakei.lan,photo-box`)。個人モードでは、ブラウザが送る `Host` のホストが IP アドレス、`localhost`、`PUBLIC_BASE_URL` のホスト、ここに書いたホスト名のどれでもない要求を 421 で断ります(DNS リバインディング対策。ADR-0019 2章)。IP アドレスか `localhost` で開くなら指定は要りません。LAN の別の PC からホスト名で開くときに、そのホスト名を書きます。oidc モードでは `Host` を確かめません |
| `SECURITY_HEADERS` | `true` | 応答にセキュリティのヘッダーを付けます。全応答に `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`(フレームへの埋め込みを禁止)、`Referrer-Policy: same-origin`(別のサイトへ URL を Referer で渡しません。共有のページは ADR-0029 のとおり `no-referrer`)を、画面の HTML に Content-Security-Policy(スクリプトは同じオリジンのファイルだけ、`frame-ancestors 'none'` など)を付けます。リバースプロキシで自分の値を付けるときだけ `false` にします(共有のページの `no-referrer` は `false` でも付きます)。GAKEI を他のページの `iframe` に埋め込むことはできません |
| `DATABASE_URL` | なし(SQLite) | メタデータの DB を PostgreSQL にする場合の接続先(`postgresql://user:pass@host:5432/gakei`。ADR-0027)。指定しても、画像のために `DATA_DIR` は引き続き必要です。詳しくは [postgresql.md](postgresql.md) |
| `STORAGE_BACKEND` | `local` | 画像の原本と派生の保存先。`local`(`DATA_DIR`)、`azure_blob`(Azure Blob Storage)、`s3`(S3 互換ストレージ)。ADR-0028。`local` 以外でも、アバターや `secrets.json` などのために `DATA_DIR` は引き続き必要です。詳しくは [object-storage.md](object-storage.md) |
| `AZURE_STORAGE_CONTAINER` | なし | `azure_blob` のときのコンテナ名(必須)。コンテナは先に作っておきます |
| `AZURE_STORAGE_CONNECTION_STRING` | なし | `azure_blob` の接続文字列(アカウントのキーを含む)。`AZURE_STORAGE_ACCOUNT_URL` とはどちらか一方 |
| `AZURE_STORAGE_ACCOUNT_URL` | なし | `azure_blob` のアカウントの URL(`https://<アカウント名>.blob.core.windows.net`)。認証は `DefaultAzureCredential`(マネージド ID、`az login` など) |
| `S3_BUCKET` | なし | `s3` のときのバケット名(必須)。バケットは先に作っておきます。資格情報は `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` や IAM ロールなど、boto3 の標準の探し方に任せます |
| `S3_REGION` | なし | `s3` のリージョン(Cloudflare R2 は `auto`) |
| `S3_ENDPOINT_URL` | なし(AWS S3) | AWS 以外の S3 互換ストレージの接続先(例: `https://<アカウント ID>.r2.cloudflarestorage.com`) |
| `S3_FORCE_PATH_STYLE` | `false` | `true` でパス形式の URL で接続する(仮想ホスト形式を受けない互換ストレージ向け) |
| `OPENAI_MAX_RETRIES` | `4` | 5xx や接続のエラーの再試行回数。再試行は OpenAI SDK が行います。429(レート制限)は、この回数に関わらず GAKEI が待って送り直します([並列実行とレート制限](#並列実行とレート制限)) |
| `OPENAI_TIMEOUT_SECONDS` | `600` | 1リクエストのタイムアウト(秒)。4K や高品質の生成は数分かかります |
| `MODERATION` | `low` | Generate のときに送る表現の制限。`auto` または `low` です。設定画面(設定 → OpenAI)で保存すると、そちらが優先されます |
| `COMFYUI_URL` | なし(無効) | ローカルの ComfyUI の URL(例: `http://127.0.0.1:8188`)。通常は設定画面(設定 → ComfyUI)から接続します。ループバック以外を指定すると、起動時に警告を出します |
| `COMFYUI_TIMEOUT_SECONDS` | `1800` | ComfyUI の1回の実行を待つ上限(秒)。設定画面(設定 → ComfyUI)で保存すると、そちらが優先されます |
| `SDWEBUI_URL` | なし(無効) | Stable Diffusion WebUI(A1111 互換の API)の URL(例: `http://127.0.0.1:7860`)。通常は設定画面(設定 → SD WebUI)から接続します。ユーザー名・パスワードを URL に含めることはできません(Basic 認証は画面で設定します)。ループバック以外を指定すると、起動時に警告を出します。詳しくは [sdwebui.md](sdwebui.md) |
| `SDWEBUI_TIMEOUT_SECONDS` | `600` | SD WebUI の1回の実行を待つ上限(秒)。設定画面(設定 → SD WebUI)で保存すると、そちらが優先されます |
| `GEMINI_API_KEY` | なし | Gemini API のキー(Nano Banana 3。実験。ADR-0064)。通常は設定画面(設定 → Gemini)で保存します。ここに書くと画面で保存した値より優先され、画面からは変更・削除できません。キーがあっても、設定画面で有効にするまでは使いません。画像の生成に無料枠は無く、実行のたびに課金されます |
| `GEMINI_TIMEOUT_SECONDS` | `600` | Gemini の1回の実行を待つ上限(秒) |
| `MODS_DIR` | `DATA_DIR/mods` | Python の Mod を置くフォルダ(ADR-0051)。Mod ごとのフォルダにマニフェスト `gakei-mod.toml` と Python のモジュールを置きます。置いただけでは動かず、管理者設定の「Mod」で有効にしたものだけを読み込みます。Mod は GAKEI と同じ権限で動くので、ほかの人が書き込めるフォルダにしないでください。詳しくは [mods.md](mods.md) |
| `AUTH_MODE` | なし(`none`) | `none`(個人モード。認証なし)か `oidc`(OIDC でログイン。ADR-0019)。通常は書かず、管理者設定の「認証」で切り替えます(ADR-0034)。書くと画面の設定より優先し、画面では切り替えられなくなります。締め出されたときは `AUTH_MODE=none` を書いて再起動します。手順は [auth.md](auth.md) |
| `OIDC_ISSUER` | なし | OIDC 発行者の URL(例: `https://keycloak.example.com/realms/gakei`)。末尾に `/.well-known/openid-configuration` を付けた Discovery 文書を読みます。oidc のとき必須。画面の設定が優先します |
| `OIDC_CLIENT_ID` | なし | IdP に登録したクライアント ID。oidc のとき必須。画面の設定が優先します |
| `OIDC_CLIENT_SECRET` | なし | クライアントシークレット。空なら public client(PKCE のみ)として扱います。`DATA_DIR/secrets.json` に画面で保存したものがあればそちらを使います。画面で接続を登録した後(または画面で有効にした後)は、この値は読みません |
| `OIDC_SCOPES` | `openid profile email` | 要求するスコープ(空白区切り)。画面の設定が優先します |
| `PUBLIC_BASE_URL` | なし | 利用者がブラウザで開く URL(例: `https://gakei.example.com`)。IdP からの戻り先は `{PUBLIC_BASE_URL}/api/auth/callback` です。`https` ならセッション Cookie に `Secure` を付けます。oidc のとき必須。認証の設定では画面の値が優先します。共有リンク(`{PUBLIC_BASE_URL}/s/{トークン}`)と MCP の接続先の表示にも使います(無ければリクエストの URL から組み立てます。[sharing.md](sharing.md)) |
| `AUTH_ADMIN_EMAILS` | 空 | 管理者にするメールアドレス(カンマ区切り。大文字小文字は無視)。リクエストのたびに評価します(ログインし直す必要もセッションを消す必要もありません。L-3、2026-09-27 追記)。画面の設定が優先します |
| `AUTH_ALLOWED_EMAIL_DOMAINS` | 空(制限なし) | ログインを許すメールアドレスのドメイン(カンマ区切り。例: `example.co.jp,example.com`)。Google のように誰でもアカウントを持てる IdP では必ず指定します。`AUTH_ADMIN_EMAILS` の人は常に許します。これもリクエストのたびに評価します(L-3、2026-09-27 追記)。画面の設定が優先します |
| `AUTH_SESSION_HOURS` | `720` | ログインしてからセッションが切れるまでの時間。1〜720(30日)の範囲(I-10、2026-09-27 追記)。既定は 30日です(2026-10-01 改訂。以前は 12)。画面の設定が優先します |
| `AUTH_SECRET` | なし | ログイン手続き中の一時 Cookie の署名鍵。未指定なら起動時に生成して `DATA_DIR/secrets.json` に保存します。画面では扱いません |

認証の設定は、管理者設定の「認証」(`/settings/authentication`)でも行えます(ADR-0034)。`AUTH_MODE` を除く認証の変数(`OIDC_*`、`PUBLIC_BASE_URL`、`AUTH_ADMIN_EMAILS`、`AUTH_ALLOWED_EMAIL_DOMAINS`、`AUTH_SESSION_HOURS`)は、画面で保存していない項目の初期値になります。画面から認証を有効にすると、`.env` から来ていた値は DB(シークレットは `secrets.json`)に書き写され、以後は `.env` から消しても動きます。`AUTH_MODE` だけは `.env` が画面より優先します(緊急の無効化に使います。[auth.md](auth.md) の「締め出されたとき」)。

実効のモードが oidc で、発行者、クライアント ID、`PUBLIC_BASE_URL`(`OIDC_ISSUER`、`OIDC_CLIENT_ID`、`PUBLIC_BASE_URL`。画面の設定と `.env` を合わせて見ます)のいずれかが無いと、起動を中止して足りない項目を表示します。モードが画面の設定から来ているときは、`.env` に `AUTH_MODE=none` を書いて再起動するよう案内します。`OIDC_ISSUER` と `PUBLIC_BASE_URL` の形式(`http`/`https` で、ホストを含む URL であること)も起動時に検査し、不正なら起動を中止します。ループバック(`127.0.0.1` など)以外への `http` は、起動は続けるが警告を出します(L-4、2026-09-27 追記)。

`DATA_DIR` に相対パスを書くと、サーバーの作業ディレクトリ(`backend/`)からの位置として解釈されます。

`DATA_DIR/assets/` の原本は、プロバイダー・モデル別、月別のフォルダに保存されます(例: `assets/openai/gpt-image-2.5/2026-09/20260929-093015_1a2b3c4d.png`。アップロードは `assets/uploads/`、マスクは `assets/masks/`、スケッチは `assets/sketches/`。ADR-0026)。以前のバージョンで保存した画像は `assets/{2文字}/` に残り、移しません。同じ内容の画像は、最初に保存した場所の 1 つのファイルを共有します。

設定画面からダウンロードしたモデルは `DATA_DIR/models/` に置きます(自動タグの WD Tagger は `models/wd/`、画像の埋め込みの CLIP は `models/clip/`。[auto-tags.md](auto-tags.md)、[embeddings.md](embeddings.md))。`STORAGE_BACKEND` を変えても、モデルは `DATA_DIR` に置きます。消しても設定画面からダウンロードし直せます。画像の埋め込みに環境変数は無く、管理者設定の「埋め込み」で設定します。

**`DATA_DIR` の中のファイルを、ファイルマネージャーなどで直接消したり動かしたり名前を変えたりしないでください。** DB に記録した場所と合わなくなり、画像が表示できなくなります。画像の削除は画面から行います。`DATA_DIR` をフォルダごとバックアップに取るのは構いません。設定を残したまま画像と履歴を初期化したいときは、GAKEI を止めて画像を消した(退避した)後に、DB を合わせるツールを実行します([reconcile-storage.md](reconcile-storage.md))。

`STORAGE_BACKEND` を `azure_blob` か `s3` にすると、原本と派生は `DATA_DIR` ではなく、コンテナ(バケット)の中に同じキーで保存されます。起動時に接続と読み書きを確かめ、できなければ起動を中止します。ローカルから移すツールもあります([object-storage.md](object-storage.md))。

## 並列実行とレート制限

OpenAI の生成は、上限の範囲で並べて実行します(ADR-0065)。上限は管理者設定の「OpenAI」の「並列実行」で決め、保存すると次に始まる実行から効きます。環境変数はありません。ComfyUI と SD WebUI は1件ずつ実行します。

| 項目 | 既定 | 内容 |
|---|---|---|
| 同時に実行する数 | 4 | 1〜100。増やすほど、メモリと接続を多く使います |
| リクエスト数(共通) | 制限なし | 1分あたりのリクエスト数(RPM) |
| 画像数(共通) | 20 | 1分あたりの画像数(IPM)。1回に複数枚を作る生成は、その枚数で数えます |
| モデルごとの値 | 共通 | 値を入れたモデルは単独で数えます。ほかのモデルは、共通の値に対して合計で数えます |

- **OpenAI:** 画像モデルの上限は画像数(IPM)で決まります。組織の [Limits](https://platform.openai.com/settings/organization/limits) ページの値を「画像数」に入れます。モデルごとに上限が別なら、モデルの行に入れます。
- **LiteLLM などのプロキシ、Azure OpenAI:** デプロイメントや API キーに決めた RPM を「リクエスト数」に入れます。デプロイメントごとに違うときは、モデルの行に入れます。画像数の上限が無ければ、「画像数」は空欄にします。
- 複数の人が待っているときは、実行中の数が少ない人の分から始めます。1人だけが使っているときは、その人が枠を全部使えます。
- 上限を超えて 429 が返ったときは、そのモデルの新しい開始を止め、待ってから送り直します。10 分たっても受け付けられなければ失敗にします。残高や予算の不足は、待たずに失敗にします。

## Docker(ADR-0016、ADR-0021)

`compose.yaml` で起動する場合、コンテナ内の `HOST`/`PORT`/`DATA_DIR` は `0.0.0.0`/`8000`/`/data` に固定されており、`.env` で指定しても上書きされません。ホスト側に公開するアドレスとポートは、代わりに Compose 専用の変数で指定します。

`ghcr.io/zolgear/gakei` の公開イメージを使う場合(clone 不要)も同様で、`docker run -e` や `--env-file` で渡した環境変数がそのまま使えます。手順は [docker.md](docker.md) を参照してください。

| 変数 | 既定 | 内容 |
|---|---|---|
| `GAKEI_BIND` | `127.0.0.1` | ホスト側の待ち受けアドレス |
| `GAKEI_PORT` | `8000` | ホスト側の待ち受けポート |
| `POSTGRES_PASSWORD` | なし(必須) | リポジトリの `compose.yaml` に同梱した PostgreSQL(ADR-0027)のパスワード。未指定だと `docker compose up` が起動しません。SQLite で使う場合の切り替え方は [postgresql.md](postgresql.md) |
