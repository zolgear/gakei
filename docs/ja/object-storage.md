# 画像を Azure Blob Storage / S3 互換ストレージに保存する(ADR-0028)

[English](../object-storage.md) | 日本語

GAKEI は既定で、画像の原本と派生(サムネイル・カード・プレビュー)を `DATA_DIR` の下(`assets/`、`derived/`)に保存します。サーバーに置く場合は、環境変数 `STORAGE_BACKEND` で保存先を **Azure Blob Storage** か **S3 互換ストレージ**(AWS S3、Cloudflare R2 など)に切り替えられます。容量の心配とバックアップ(論理削除、バージョニング、冗長化)をストレージ側に任せられます。

- 切り替わるのは画像の原本と派生だけです。アバター(`DATA_DIR/avatars/`)、`secrets.json`、ONNX のモデル、SQLite の DB などは、これまでどおり `DATA_DIR` に置きます。**オブジェクトストレージを使う場合も `DATA_DIR` は要ります。**
- 設定画面からは変えません(`DATABASE_URL` と同じく、データの置き場所が変わるため)。
- キー(オブジェクトの名前)はローカルと同じです(例: `assets/openai/gpt-image-2.5/2026-09/20260929-093015_1a2b3c4d.png`、`derived/{sha256}/thumb.webp`。派生の作り方の版が 2 以降なら `derived/{sha256}/thumb.v2.webp`。ADR-0036)。そのため、ローカルから移すときに DB を書き換えずに済みます。
- 配信は、これまでどおり GAKEI の API を経由します(署名付き URL へのリダイレクトはしません)。**コンテナ(バケット)は非公開のままでよいです。**
- オブジェクトストレージからの原本の配信では、Range 要求(ファイルの一部だけの取得)に応えません。ビューアは原本を丸ごと読むので影響はありません。
- GAKEI のプロセス(コンテナ)は、これまでどおり1つだけにします(ADR-0027 3章)。

**確認の範囲:** Azure Blob Storage は Azurite(公式のエミュレーター)で確かめました。S3 は moto(AWS の API をまねるライブラリ)で確かめました。Cloudflare R2 と AWS S3 そのものでは確かめていません。

## 共通の準備

- **コンテナ(バケット)は先に作っておきます。** GAKEI は作りません(作成の権限を持たせないため)。
- GAKEI に要る権限は、オブジェクトの読み取り・書き込み・存在の確認です。**`deny` の判定を返す Mod を使うなら、削除の権限も要る:** 拒否された画像の原本と派生を、GAKEI が保存先から消します([mods.md](mods.md))。権限が無いとファイルは保存先に残り、失敗はサーバーのログに出て、次の起動のときに消し直します。画面からの画像の削除は論理削除で、オブジェクトは消しません。存在の確認は、オブジェクトの有無を HEAD で問い合わせ、無ければ 404 を受け取ることを指します。AWS S3 では、これに**バケットに対する `s3:ListBucket`** が要ります(無いと、存在しないキーに 404 ではなく 403 が返ります。下の「S3 互換ストレージ」を参照)。Azure Blob Storage では、読み取りの権限があれば 404 が返ります。
- 起動時に、コンテナ(バケット)に接続でき読み書きできるかを確かめます。確かめるために `.gakei/startup-check` というオブジェクトを毎回上書きします(消さずに残ります)。バージョニングを有効にしている場合は、起動のたびにこのオブジェクトの版が1つ増えます。確かめられなければ、理由を表示して起動を中止します。
- S3 互換ストレージでは、起動時にさらに次の2つを確かめます。無いキー(`.gakei/startup-check-absent`。書き込まない)の確認が 404 になること(403 なら権限不足として起動を中止する)と、条件付きの書き込み(`If-None-Match: *`)に対応していること(下の「同名のオブジェクトについて」)。
- 保存先への接続は 5 秒、応答の途切れは 30 秒で諦めます。
- 接続文字列や秘密鍵は、ログにも画面にも出しません。

## Azure Blob Storage

```dotenv
STORAGE_BACKEND=azure_blob
AZURE_STORAGE_CONTAINER=gakei-images
```

接続は、次のどちらか一方で指定します(両方を書くと起動を中止します)。

### 接続文字列で接続する

Azure portal のストレージアカウント →「アクセスキー」にある接続文字列をそのまま書きます。

```dotenv
AZURE_STORAGE_CONNECTION_STRING=DefaultEndpointsProtocol=https;AccountName=...;AccountKey=...;EndpointSuffix=core.windows.net
```

接続文字列にはアカウントのキーが入っています。`.env` を他人と共有しないでください。

### マネージド ID などで接続する(`DefaultAzureCredential`)

```dotenv
AZURE_STORAGE_ACCOUNT_URL=https://<アカウント名>.blob.core.windows.net
```

認証は `DefaultAzureCredential` に任せます。Azure 上ではマネージド ID、ローカルでは `az login` のログイン、あるいは `AZURE_CLIENT_ID` / `AZURE_TENANT_ID` / `AZURE_CLIENT_SECRET`(サービスプリンシパル)などが使われます。使う ID に、コンテナに対する「ストレージ BLOB データ共同作成者」(Storage Blob Data Contributor)のロールを割り当てます。

## S3 互換ストレージ

```dotenv
STORAGE_BACKEND=s3
S3_BUCKET=gakei-images
S3_REGION=ap-northeast-1
```

| 変数 | 内容 |
|---|---|
| `S3_BUCKET` | バケット名(必須) |
| `S3_REGION` | リージョン。AWS S3 では指定します |
| `S3_ENDPOINT_URL` | AWS 以外の互換ストレージの接続先 |
| `S3_FORCE_PATH_STYLE` | `true` にすると、パス形式の URL(`https://endpoint/bucket/key`)で接続します。仮想ホスト形式を受けない互換ストレージで使います |

資格情報は boto3 の標準の探し方に任せます。環境変数 `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`、`~/.aws/credentials`、EC2 や ECS の IAM ロールなどが使われます。

```dotenv
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
```

AWS S3 の IAM ポリシーでは、バケットの中のオブジェクトに対する `s3:GetObject` と `s3:PutObject` に加えて、バケットに対する `s3:ListBucket` を許可します。オブジェクトに対する `s3:DeleteObject` は、Mod の `deny` の判定と、派生画像を消すメンテナンスのツールで要ります(どちらも使わないなら外してよいです)。`s3:ListBucket` が無いと、AWS S3 は存在しないキーの問い合わせに 404 ではなく 403(AccessDenied)を返すため、GAKEI は画像の有無を判定できません。その場合は起動時の確認で、`s3:ListBucket` が要る旨を表示して起動を中止します。

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::gakei-images/*"
    },
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::gakei-images"
    }
  ]
}
```

### Cloudflare R2

R2 の「API トークン」でアクセスキーを作り(権限は「オブジェクトの読み取りと書き込み」、対象はそのバケットだけ)、次のように書きます。

```dotenv
STORAGE_BACKEND=s3
S3_BUCKET=gakei-images
S3_REGION=auto
S3_ENDPOINT_URL=https://<アカウント ID>.r2.cloudflarestorage.com
AWS_ACCESS_KEY_ID=<アクセスキー ID>
AWS_SECRET_ACCESS_KEY=<シークレットアクセスキー>
```

### 同名のオブジェクトについて

同じ名前のオブジェクトを上書きしないよう、原本は条件付きの書き込み(`If-None-Match: *`)で保存し、同名があれば末尾に `-2`、`-3` を付けます。起動時に、`.gakei/startup-check` に条件を付けて書き込み、対応しているかを確かめます。

- 412 が返る(対応している): そのまま起動します。
- 条件を無視して上書きする: 警告をログに出して起動します。この場合は上書きが起こりえますが、名前に Asset の id の先頭 8 文字が入るので、実際に同名になることはまずありません。
- 条件付きの書き込みそのものを拒否する(400、501 など): 画像の原本を保存できないので、起動を中止します。

## Docker で使う

`.env` に上の変数を書いて `docker compose up -d` します(Compose は `.env` を読み込みます)。公開イメージを `docker run` する場合は `-e` や `--env-file` で渡します。画像はコンテナのボリュームに溜まらなくなりますが、`DATA_DIR`(`/data`)のボリュームは引き続き要ります。

## ローカルからの移行

既にローカル(`DATA_DIR`)に画像がある GAKEI を、オブジェクトストレージに移すツールを用意しています。

```bash
uv run python -m app.tools.migrate_storage --to azure_blob|s3 [--dry-run]
```

- 先に **GAKEI を止めます**。動かしたまま移すと、移行中に増えた画像が抜けます。
- 移行先の接続は、上の環境変数(`AZURE_STORAGE_*` / `S3_*`、S3 の資格情報)で指定します。移行先の種類は `--to` で指定します(`STORAGE_BACKEND` の値は見ません)。
- DB の全 Asset(削除済みを含む)の原本と、`DATA_DIR/derived/` の派生を、**同じキーでコピーします**。DB は書き換えません。
- 移行先に同じキーがあれば、大きさが同じなら飛ばし、違えば中止します(上書きしません)。ただし派生(`derived/...`)は原本から作り直せるので、大きさが違えば警告を表示して上書きします。途中で止まっても、もう一度実行すれば続きからコピーします。
- 移行先との通信に失敗した場合は、理由を表示して中止します(もう一度実行すれば続きからコピーします)。
- DB にあってローカルに無い原本(手で消されたものなど)は、件数を表示するだけで中止しません。
- `--dry-run` を付けると、移行先には接続せず、コピーする対象の件数と合計サイズを表示するだけになります。
- **ローカルのファイルは消しません。** 戻したい場合は `STORAGE_BACKEND` を外せば、元の状態(移行時点)で動きます。移行後に増えた画像はローカルにはありません。
- オブジェクトストレージからローカルへ戻すツールは用意していません。

移行が終わったら、`STORAGE_BACKEND` ほかの環境変数を設定して GAKEI を起動します。

### Docker での実行例

```bash
docker compose stop gakei
docker compose run --rm gakei python -m app.tools.migrate_storage --to s3 --dry-run
docker compose run --rm gakei python -m app.tools.migrate_storage --to s3
# .env に STORAGE_BACKEND=s3 を足してから
docker compose up -d gakei
```

## 派生画像の作り直し(ADR-0036)

保存先がローカルでもオブジェクトストレージでも同じです。派生(サムネイル・カード・プレビュー)は作り方の版ごとに別のキーに置き、今の版の派生が無ければ、表示したときに原本から作って保存します(欠けた派生も同じく作り直します)。GAKEI を更新して版が上がった直後は、一覧を開くたびに原本のデコードが走って重くなるので、前もって作っておけるツールを用意しています。

```bash
uv run python -m app.tools.regenerate_derivatives [--dry-run] [--prune]
```

- **GAKEI を止めずに実行できます。** DB は読むだけで、派生の書き込みは表示のときに作るのと同じ内容の上書きにしかなりません。
- DB の全 Asset(削除済みを含む)について、今の版の派生が無ければ原本から作ります。同じ内容の画像は派生を共有するので1回だけ作ります。途中で止まっても、もう一度実行すれば続きから作ります。
- 原本が無い・読めない画像は、件数を表示するだけで中止しません。保存先との通信に失敗した場合は、理由を表示して中止します。
- `--prune` を付けると、今の版以外の派生(古い版の `derived/{sha256}/thumb.webp` など)を消します。原本と、今の版の派生には触れません。古い版の派生は使われないので、消さなくても動きます。オブジェクトストレージでは、削除の権限(S3 の `s3:DeleteObject`、Azure の BLOB の削除)が要ります(GAKEI 本体が削除の権限を使うのは、Mod の `deny` の判定のときだけ)。
- `--dry-run` を付けると、作る件数(`--prune` なら消す件数も)を表示するだけで、何も書かない・消しません。

Docker では `docker compose run --rm gakei python -m app.tools.regenerate_derivatives --dry-run` のように実行します(動いている GAKEI は止めなくてよいです)。

## バックアップ

- **DB と画像の保存先は対で戻す必要があります**(ADR-0027 7章と同じ)。片方だけ古いものに戻すと、来歴の記録と実際の画像が食い違います。
- オブジェクトストレージ側の論理削除(Azure の「BLOB の論理的な削除」、S3 のバージョニングなど)を有効にしておくことを勧めます。誤って消したり上書きしたりしても戻せます。
- `DATA_DIR`(アバター、`secrets.json` など)も、これまでどおりバックアップに取ります。

## 注意

- **コンテナ(バケット)の中のオブジェクトを、直接消したり動かしたり名前を変えたりしないでください。** DB に記録したキーと合わなくなり、画像が表示できなくなります。画像の削除は画面から行います(論理削除)。画像と履歴を初期化したいときは、GAKEI を止めて `assets/` の下を消した(退避した)後に、DB を合わせるツールを実行します([reconcile-storage.md](reconcile-storage.md))。
- **コンテナ(バケット)は非公開にします。** GAKEI は API を通して配信するので、公開は要りません。
- 1つのコンテナ(バケット)を複数の GAKEI で共有しないでください。
