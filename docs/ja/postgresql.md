# PostgreSQL を使う(ADR-0027)

[English](../postgresql.md) | 日本語

GAKEI は既定でメタデータを `DATA_DIR/gakei.db`(SQLite)に保存します。個人の PC ではこれで十分ですが、複数人でサーバーに置く場合は、`DATABASE_URL` を指定して PostgreSQL に切り替えられます。

対象は **PostgreSQL 15 以上です**(CI では 17 で確認しています)。`DATABASE_URL` を指定しても、画像やアバターなどのファイルは引き続き `DATA_DIR` に置きます(移りません)。

今回の対応はメタデータの DB を選べるようにするだけで、ジョブの実行は変わりません。**GAKEI のプロセス(コンテナ)は PostgreSQL を使う場合も1つだけ**にします。同じ DB に2つの GAKEI をつなぐと、進捗の配信(SSE)が届かなくなったり、起動時の「実行中のまま止まった Run を戻す」処理が他方の Run を壊したりします。

## Compose で使う

リポジトリの `compose.yaml` は PostgreSQL を同梱しています。`.env` に `POSTGRES_PASSWORD` を指定するだけでよいです(未指定だと起動しません)。パスワードは `DATABASE_URL` に埋め込まれるので、英数字だけにします(`@` `/` `:` `#` などの記号が入ると接続できません)。

```dotenv
POSTGRES_PASSWORD=好きなパスワード
```

```bash
docker compose up -d --build
```

SQLite のまま使いたい場合は、`compose.yaml` の中の「SQLite で使う場合」のコメントに従って、`postgres` サービス、`gakei` の `depends_on` と `DATABASE_URL`、`gakei-pg` ボリュームをコメントアウトします。

**既存の Compose 利用者への注意:** 更新後にそのまま `docker compose up` すると、空の PostgreSQL につながり、今までのデータ(履歴・世代情報)が見えなくなります。画像のファイル自体はボリューム `gakei-data` に残っていて消えません。下の「SQLite から PostgreSQL への移行」で移すか、上のコメントアウトで SQLite のまま使います。

## pgvector(画像の埋め込みの索引)

画像の埋め込み(ADR-0033)を使うとき、PostgreSQL で拡張 `vector`([pgvector](https://github.com/pgvector/pgvector))を使えれば、類似度の検索に索引(HNSW)を使います。同梱の Compose は拡張入りのイメージ `pgvector/pgvector:pg17` を使います。

- 以前の `postgres:17` から替えても、メジャーバージョンが同じなので、ボリューム `gakei-pg` のデータはそのまま使えます。
- 拡張は、GAKEI が起動時(マイグレーション)に `CREATE EXTENSION IF NOT EXISTS vector` で作ります。拡張が入っていない、作る権限が無いなどで作れなければ、拡張を使わずに動きます(ベクトルは DB に保存し、検索は GAKEI のプロセスの中で全件と比べます)。
- 外部の PostgreSQL で使う場合は、サーバーに pgvector を入れ、GAKEI の DB ユーザーが拡張を作れるようにするか、管理者が先に `CREATE EXTENSION vector;` を実行しておきます。後から入れた場合は、次の起動で列を足し、保存済みのベクトルから埋めます。
- どちらの方式で動いているかは、`GET /api/settings/embeddings` の `index_backend`(`pgvector` か `numpy`)で確かめられます。

## 外部の PostgreSQL に接続する

`run.sh` / `run.bat`、Docker いずれの場合も、`DATABASE_URL` を指定すればマネージドサービスなど外部の PostgreSQL につなげます。

```dotenv
DATABASE_URL=postgresql://user:pass@host:5432/gakei
```

`postgresql://` と `postgres://` はどちらも使えます。ドライバは psycopg 3 です。接続できない場合は、分かる文言を出して起動を中止します。接続文字列はログや画面には出しません(出す場合もパスワードは伏せます)。

GHCR の公開イメージ(`ghcr.io/zolgear/gakei`)を `docker run` する場合も、`-e DATABASE_URL=...` を渡すだけでよいです。

PostgreSQL は NUL 文字(`\u0000`)を保存できないため、GAKEI は DB の種類に関わらず、NUL を含むリクエストを 422 で拒み、アップロードした画像の埋め込みメタ情報やプロバイダーの応答などから来る NUL は取り除いて保存します(ADR-0027 2章)。

## SQLite から PostgreSQL への移行

既に SQLite で使っている GAKEI のデータを PostgreSQL に移すツールを用意しています。

```bash
uv run python -m app.tools.migrate_to_postgres --to postgresql://user:pass@host/gakei [--from PATH] [--dry-run]
```

- 先に **GAKEI を止めます**。動かしたまま移すと、移行中に書き込まれた分が抜けます。
- 読み込み元は既定で `DATA_DIR/gakei.db` です。別の場所にある場合は `--from` で指定します。
- 読み込み元のスキーマが最新でないと中止します。先に今の版の GAKEI を一度起動すればマイグレーションが最新になります。
- **移行先は空の DB に限ります。** GAKEI のテーブルが1つでもあれば中止します。移行先には Alembic で最新のスキーマを作ってから、全テーブルを外部キーの順にコピーし、最後に行数を突き合わせます。途中で失敗したら全体をロールバックします。
- `--dry-run` を付けると、書き込みはせず、両方に接続してテーブルごとの行数を表示するだけになります。
- **画像のファイル(`DATA_DIR`)は移しません。** 移行後も同じ `DATA_DIR` を使い続けます。
- **元の SQLite ファイルは消しません。** 戻したい場合は `.env` などから `DATABASE_URL` を外せば、元の SQLite の状態(移行時点)に戻ります。移行後に PostgreSQL 側だけで増えたデータは戻りません。
- 逆(PostgreSQL → SQLite)のツールは用意していません。

### Docker での実行例

Compose でコンテナを起動したまま、一時的な別コンテナでツールを走らせます(GAKEI 本体は先に止めます)。

```bash
docker compose stop gakei
docker compose run --rm gakei python -m app.tools.migrate_to_postgres \
  --from /data/gakei.db --to "$DATABASE_URL"
docker compose up -d gakei
```

`$DATABASE_URL` は `.env` の `POSTGRES_PASSWORD` を使って組み立てます(`postgresql://gakei:${POSTGRES_PASSWORD}@postgres:5432/gakei`)。`/data/gakei.db` はボリューム `gakei-data` の中の、これまで使っていた SQLite ファイルです。

## バックアップ

- **SQLite の場合:** これまでどおり `DATA_DIR` をまるごと取ればよいです。
- **PostgreSQL の場合:** DB は `pg_dump` などで別に取り、画像のために `DATA_DIR` も取ります。**DB と `DATA_DIR` は対で戻す必要があります**(片方だけ古いものに戻すと、来歴の記録と実際のファイルが食い違います)。

Compose で同梱の PostgreSQL を使っている場合の例:

```bash
# DB
docker compose exec postgres pg_dump -U gakei gakei | gzip > gakei-db.sql.gz

# 画像・secrets.json など(DATA_DIR)
docker run --rm -v gakei-data:/data -v "$PWD":/backup busybox \
  tar czf /backup/gakei-data.tgz -C /data .
```

戻すときは、両方を同じタイミングで取ったものに揃えます。GAKEI の版を戻す(イメージのタグを戻す)ときも、更新前に取ったものに戻します。新しい版で移行した DB のまま古い版を起動すると、「より新しい版の GAKEI で使われています」と出して、DB を変えずに起動を中止します(Issue #84)。

```bash
docker compose stop gakei
gunzip -c gakei-db.sql.gz | docker compose exec -T postgres psql -U gakei gakei
docker run --rm -v gakei-data:/data -v "$PWD":/backup busybox \
  sh -c "rm -rf /data/* && tar xzf /backup/gakei-data.tgz -C /data"
docker compose up -d gakei
```
