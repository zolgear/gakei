# GAKEI

[English](README.md) | 日本語

**AI で作った画像の「どう作ったか」を記録し、見えるようにする。自分の環境で動かす画像生成ツール。**

![約30秒の紹介: 直しを頼み、結果を見比べ、系列グラフをたどり、記録されたプロンプトを読み、画像を探し出す](docs/images/demo-ja.webp)

## はじまりは、一軒のカフェ

AI にカフェの絵を頼むと、棚に植物が並ぶ明るい店内が出てきた。思い描いたものに近いので、続けてみる。秋にしてみる。雨の夜にしてみると、これだ、と思う。カウンターに眠る三毛猫を足し、最後にイラスト調も試してみる。

ひと月後、誰かがその猫を指して聞く。「これ、どうやって作ったの?」

画像はダウンロードフォルダにある。ほとんど同じ見た目の40枚に紛れて。プロンプトを書いた入力欄は、とうに消してしまった。どの夜の絵から始めたのかも、もう思い出せない。

## 試したことが、すべて残る

GAKEI では、「生成」を押すと記録も一緒に作られる。プロンプト、送ったパラメーター、入力画像、モデル、日時、そして結果。保存し忘れることがない。

失敗も中止も記録する。うまくいかなかったことが分かれば、同じ失敗を繰り返さずに済むからだ。もう一度実行すると新しい記録が加わり、前の記録はそのまま残る。

## 記録がつながる

画像を編集すると、GAKEI は新しい画像を元の画像と結び付ける。カフェの試行錯誤は、上から下へ読める一枚の図になる。

![系列グラフ: 昼のカフェから、秋と雨の夜の2つに枝分かれしている](docs/images/lineage-branch-ja.webp)

途中でやめた秋のカフェも、ここに残っている。開いて、何を頼んだかを確かめ、そこから続きを作れる。

画像が増えてきたら、言葉で説明して探すことも、似た画像が集まる地図を眺めて探すこともできる。

## 画像と一緒に、記録も渡せる

猫の絵を誰かに渡すとき、その経緯も一緒に渡せる。途中の原本とプロンプトをすべて ZIP に書き出せば、納品先は何もインストールせずにブラウザで記録を開ける。同僚なら、自分の GAKEI に取り込んで次の編集を始められる。

## 手元に置いておける

GAKEI は自分の PC やサーバーで動く。画像は手元のフォルダに、記録はその隣の SQLite に保存する。プロンプトと入力画像の送り先は、自分で選んだ画像モデルになる。既定は OpenAI で、自分で動かしている ComfyUI や Stable Diffusion WebUI も選べる。

次に猫のことを聞かれたら、その絵を開いて見せればいい。

**[機能の一覧を見る →](docs/features.ja.md)**

## 必要なもの

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) 22.12 以上(24 LTS 推奨)。画面のビルドに使う
- OpenAI の API キー(画像 API を使えるもの)

Python と [uv](https://docs.astral.sh/uv/) は起動スクリプトが用意する(uv がなければ、インストールしてよいか確認してから入れる)。動作を確認している OS は Windows と Linux。

## クイックスタート

```bash
git clone https://github.com/zolgear/gakei.git
cd gakei
./run.sh          # Windows は run.bat(エクスプローラーからダブルクリックでもよい)
```

初回は依存関係の取得と画面のビルドに数分かかる。起動するとブラウザで `http://127.0.0.1:8000` が開く。右上の歯車(設定)から OpenAI の API キーを登録すれば、生成と編集ができる。

- **更新:** `git pull` してから、もう一度 `./run.sh`(`run.bat`)を実行する。画面のソースが変わっていれば自動でビルドし直す。
- **起動オプション:** `--port 8001`、`--data-dir <絶対パス>`、`--no-browser`(ブラウザを開かない)、`--host`。
- **データ:** 生成した画像、SQLite、画面で保存した API キー(`secrets.json`)は `data/` にできる。バックアップや削除はこのディレクトリごと行う。中の画像ファイルを直接消したり動かしたりしない(画像が表示できなくなる。削除は画面から。[docs/configuration.ja.md](docs/configuration.ja.md))。

環境変数での設定(API キー、接続先、保存先、タイムアウトなど)は [docs/configuration.ja.md](docs/configuration.ja.md) にまとめてある。通常は設定しなくてよい。

## Docker

自宅サーバーや NAS、社内の Linux サーバーなど、常時起動しているマシンに置きたい場合は Docker も使える(個人の PC では上のクイックスタートを推奨)。Docker があれば Node や uv、clone も不要。

### 公開イメージで起動する(clone 不要)

```bash
docker run -d --name gakei --restart unless-stopped \
  -p 127.0.0.1:8000:8000 \
  -v gakei-data:/data \
  -e OPENAI_API_KEY=sk-... \
  ghcr.io/zolgear/gakei:latest
```

`-e OPENAI_API_KEY=...` は省いて、起動後に設定画面から登録してもよい。`.env` ファイルを使う場合は `--env-file .env` を渡す。

Compose を使う場合は、次のような最小の `compose.yaml` を自分で用意する(リポジトリの `compose.yaml` は clone してビルドする人向けで、これとは別物):

```yaml
services:
  gakei:
    image: ghcr.io/zolgear/gakei:latest
    restart: unless-stopped
    ports:
      - "127.0.0.1:8000:8000"
    volumes:
      - gakei-data:/data
volumes:
  gakei-data:
```

- **更新:** `docker pull ghcr.io/zolgear/gakei:latest` してコンテナを作り直す(`docker rm -f gakei` してから上の `docker run` をもう一度)。compose なら `docker compose pull && docker compose up -d`。**更新の前に `data/` のバックアップを取る**(起動時に DB のマイグレーションが自動で走り、戻すにはバックアップが要る。下のバックアップ例を参照)。
- **古い版に戻す:** イメージのタグを戻すときは、更新前に取ったバックアップから `data/`(PostgreSQL なら DB も)を戻す。新しい版で使った DB のまま古い版を起動すると、「より新しい版の GAKEI で使われています」と出して、DB を変えずに起動を中止する(DB は古い版に戻せないため)。
- **タグ:** `latest`(最新の安定版)のほか、`0.y`、`0.y.z` がある。一覧は GitHub の [Releases](https://github.com/zolgear/gakei/releases)。

### 自分でビルドする(変更を加えたい場合)

```bash
git clone https://github.com/zolgear/gakei.git
cd gakei
echo "POSTGRES_PASSWORD=好きなパスワード" >> .env
docker compose up -d --build
```

起動したら `http://127.0.0.1:8000` を開く。リポジトリ直下に `.env` があれば読み込む(`HOST`/`PORT`/`DATA_DIR` はコンテナ用の値で上書きする)。

- **PostgreSQL を同梱している(ADR-0027)。** `.env` に `POSTGRES_PASSWORD` を指定しないと起動しない。SQLite のまま使いたい場合は、`compose.yaml` の中のコメントに従って PostgreSQL 関連の設定をコメントアウトする。使い方と移行手順は [docs/postgresql.ja.md](docs/postgresql.ja.md)。
- **更新:** `git pull && docker compose up -d --build`

### 共通の注意事項

- **データ:** 名前付きボリュームに入る。ボリューム名は `docker run` の例では `gakei-data`、リポジトリの `compose.yaml` では `gakei_gakei-data`(先頭はコンポーズのプロジェクト名。既定ではディレクトリ名になる)。バックアップ例(ボリューム名を読み替える):
  ```bash
  docker run --rm -v gakei-data:/data -v "$PWD":/backup busybox tar czf /backup/gakei-data.tgz -C /data .
  ```
- **公開範囲:** 既定は `127.0.0.1` のみ。`docker run` の場合は `-p` の指定を変え、リポジトリの `compose.yaml` の場合は `GAKEI_BIND=0.0.0.0`(と `GAKEI_PORT`)で LAN やインターネットに公開できるが、既定では認証がないので、公開する場合は管理者設定の「認証」で OIDC の認証を有効にする([docs/auth.ja.md](docs/auth.ja.md))か、認証付きのリバースプロキシを前段に置く。
- **ComfyUI:** 同じホストで動く ComfyUI には `http://host.docker.internal:8188` で接続する(設定 → ComfyUI)。Docker で `host.docker.internal` を使うには `docker run` に `--add-host=host.docker.internal:host-gateway` を足す(リポジトリの `compose.yaml` は設定済み)。
- **画像を Azure Blob Storage / S3 互換ストレージに置ける(ADR-0028)。** `STORAGE_BACKEND` ほかの環境変数で切り替える。アバターや `secrets.json` のために、ボリューム(`DATA_DIR`)は引き続き要る。設定例と移行手順は [docs/object-storage.ja.md](docs/object-storage.ja.md)。
- **レプリカは1つだけ。** ジョブの実行が api プロセス内で行われるため、DB が SQLite・PostgreSQL のどちらでも、同じ DB / ボリュームを複数のコンテナで共有しない。

使っている版は設定画面の「GAKEI について」に出る。リリースの一覧は GitHub の [Releases](https://github.com/zolgear/gakei/releases)(手順は [docs/release.md](docs/release.md))。

## 注意事項

- **既定では認証がない。** 既定では `127.0.0.1` だけで待ち受け、同じ PC からしか開けない。複数人で使う場合は、管理者設定の「認証」で OIDC の接続(Google、Keycloak など)と管理者のメールを設定し、テストログインに成功してから認証を有効にすると、ログインが必要になる(再起動は要らない)。管理者のメールに載せた人だけが API キーなどの管理者設定を変えられる。`.env` で設定することもでき、誰もログインできなくなったときは `.env` に `AUTH_MODE=none` を書いて再起動すれば一時的に無効にできる。手順は [docs/auth.ja.md](docs/auth.ja.md)。
- **別の端末から使う場合は、SSH のポートフォワードを使う。** 例: `ssh -L 8000:127.0.0.1:8000 <サーバー>`。`--host 0.0.0.0` で LAN に公開すると、同じネットワークの誰でも、登録したキーで画像を生成したり、キーを差し替えたりできる。
- **API キーは `data/secrets.json` に平文で保存される。** `data/` を他人と共有しない。
- **ComfyUI Desktop の既定のポートは 8000 で、GAKEI と重なる。** 両方を使うときは、GAKEI を `--port 8792` などで起動する。

## 開発

GAKEI は [Claude Code](https://claude.com/claude-code) の AI エージェントで実装している。変更を加えるときも Claude Code の利用を勧める。リポジトリ直下の [CLAUDE.md](CLAUDE.md) に、コマンド、構成、作業上のルールをまとめてあり、エージェントはこれを読んでから作業する。手で変更する場合も、まず CLAUDE.md に目を通してほしい。

新しく書くコード中のコメントと文書は英語にしている。`docs/` の案内は英語と日本語の両方がある(`release.md` と `localization.md` は英語だけ)。`docs/adr/` の設計判断の記録と、既存のコード中のコメントの多くはまだ日本語で、少しずつ英語に移している。画面、サーバーが返すメッセージ、起動スクリプトの表示は、日本語と英語の両方に対応している。

### ローカルで動かす

```bash
cd frontend && npm ci && npm run build        # 画面をビルドする(dist/ をバックエンドが配信する)
cd ../backend && FAKE_PROVIDER=1 DATA_DIR=$(mktemp -d) uv run python -m app   # 課金なし・一時データで起動
```

画面を編集しながら確認するときは、バックエンドを起動したまま `frontend/` で `npm run dev` を実行する(`/api` は `127.0.0.1:8000` にプロキシされる)。`FAKE_PROVIDER` と `DATA_DIR` を省くと、実際の API キーと `data/` を使う。

### テストと lint

```bash
cd backend && uv run pytest -q && uv run ruff check . && uv run ruff format --check .
cd frontend && npm test && npm run lint && npm run build
```

API を変えたら、`frontend/` で `npm run gen:api` を実行して TypeScript の型を再生成する。

### ローカライズ

画面の文言はコードに直接書かず、言語ごとの JSON に置いている(フロントは `frontend/src/i18n/locales/`、サーバーは `backend/app/locales/`)。文言の追加、翻訳の修正、言語の追加の手順は [docs/localization.md](docs/localization.md) を参照。

## ライセンス

[Apache License 2.0](LICENSE)。著作権表示は [NOTICE](NOTICE) を参照。
