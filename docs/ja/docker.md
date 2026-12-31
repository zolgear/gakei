# Docker

[English](../docker.md) | 日本語

自宅サーバーや NAS、社内の Linux サーバーなど、常時起動しているマシンに置きたい場合は Docker も使えます(個人の PC では [getting-started.md](getting-started.md) の手順を推奨)。Docker があれば Node や uv、clone も不要です。

## 公開イメージで起動する(clone 不要)

```bash
docker run -d --name gakei --restart unless-stopped \
  -p 127.0.0.1:8000:8000 \
  -v gakei-data:/data \
  -e OPENAI_API_KEY=sk-... \
  ghcr.io/zolgear/gakei:latest
```

`-e OPENAI_API_KEY=...` は省いて、起動後に設定画面から登録してもよいです。`.env` ファイルを使う場合は `--env-file .env` を渡します。

Compose を使う場合は、次のような最小の `compose.yaml` を自分で用意します(リポジトリの `compose.yaml` は clone してビルドする人向けで、これとは別物):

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

- **更新:** `docker pull ghcr.io/zolgear/gakei:latest` してコンテナを作り直します(`docker rm -f gakei` してから上の `docker run` をもう一度)。compose なら `docker compose pull && docker compose up -d`。**更新の前に `data/` のバックアップを取ります**(起動時に DB のマイグレーションが自動で走り、戻すにはバックアップが要ります。下のバックアップ例を参照)。
- **古い版に戻す:** イメージのタグを戻すときは、更新前に取ったバックアップから `data/`(PostgreSQL なら DB も)を戻します。新しい版で使った DB のまま古い版を起動すると、「より新しい版の GAKEI で使われています」と出して、DB を変えずに起動を中止します(DB は古い版に戻せないため)。
- **タグ:** `latest`(最新の安定版)のほか、`0.y`、`0.y.z` があります。一覧は GitHub の [Releases](https://github.com/zolgear/gakei/releases) です。

## 自分でビルドする(変更を加えたい場合)

```bash
git clone https://github.com/zolgear/gakei.git
cd gakei
echo "POSTGRES_PASSWORD=好きなパスワード" >> .env
docker compose up -d --build
```

起動したら `http://127.0.0.1:8000` を開きます。リポジトリ直下に `.env` があれば読み込みます(`HOST`/`PORT`/`DATA_DIR` はコンテナ用の値で上書きします)。

- **PostgreSQL を同梱しています(ADR-0027)。** `.env` に `POSTGRES_PASSWORD` を指定しないと起動しません。SQLite のまま使いたい場合は、`compose.yaml` の中のコメントに従って PostgreSQL 関連の設定をコメントアウトします。使い方と移行手順は [postgresql.md](postgresql.md) です。
- **更新:** `git pull && docker compose up -d --build`

## 共通の注意事項

- **データ:** 名前付きボリュームに入ります。ボリューム名は `docker run` の例では `gakei-data`、リポジトリの `compose.yaml` では `gakei_gakei-data` です(先頭はコンポーズのプロジェクト名。既定ではディレクトリ名になります)。バックアップ例(ボリューム名を読み替える):
  ```bash
  docker run --rm -v gakei-data:/data -v "$PWD":/backup busybox tar czf /backup/gakei-data.tgz -C /data .
  ```
- **公開範囲:** 既定は `127.0.0.1` のみです。`docker run` の場合は `-p` の指定を変え、リポジトリの `compose.yaml` の場合は `GAKEI_BIND=0.0.0.0`(と `GAKEI_PORT`)で LAN やインターネットに公開できますが、既定では認証がないので、公開する場合は管理者設定の「認証」で OIDC の認証を有効にする([auth.md](auth.md))か、認証付きのリバースプロキシを前段に置きます。
- **ComfyUI:** 同じホストで動く ComfyUI には `http://host.docker.internal:8188` で接続します(設定 → ComfyUI)。Docker で `host.docker.internal` を使うには `docker run` に `--add-host=host.docker.internal:host-gateway` を足します(リポジトリの `compose.yaml` は設定済み)。
- **画像を Azure Blob Storage / S3 互換ストレージに置けます(ADR-0028)。** `STORAGE_BACKEND` ほかの環境変数で切り替えます。アバターや `secrets.json` のために、ボリューム(`DATA_DIR`)は引き続き要ります。設定例と移行手順は [object-storage.md](object-storage.md) です。
- **レプリカは1つだけです。** ジョブの実行が api プロセス内で行われるため、DB が SQLite・PostgreSQL のどちらでも、同じ DB / ボリュームを複数のコンテナで共有しないでください。

使っている版は設定画面の「GAKEI について」に出ます。リリースの一覧は GitHub の [Releases](https://github.com/zolgear/gakei/releases) です(手順は [release.md](../release.md))。
