# はじめかた

[English](../getting-started.md) | 日本語

自分の PC に GAKEI を入れて起動する手順。常時起動しているサーバーや NAS で動かす場合は [docker.md](docker.md) を参照。

## 必要なもの

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) 22.12 以上(24 LTS 推奨)。画面のビルドに使う
- OpenAI の API キー(画像 API を使えるもの)

Python と [uv](https://docs.astral.sh/uv/) は起動スクリプトが用意する(uv がなければ、インストールしてよいか確認してから入れる)。動作を確認している OS は Windows と Linux。

## インストールと起動

```bash
git clone https://github.com/zolgear/gakei.git
cd gakei
./run.sh          # Windows は run.bat(エクスプローラーからダブルクリックでもよい)
```

初回は依存関係の取得と画面のビルドに数分かかる。起動するとブラウザで `http://127.0.0.1:8000` が開く。右上の歯車(設定)から OpenAI の API キーを登録すれば、生成と編集ができる。

- **更新:** `git pull` してから、もう一度 `./run.sh`(`run.bat`)を実行する。画面のソースが変わっていれば自動でビルドし直す。
- **起動オプション:** `--port 8001`、`--data-dir <絶対パス>`、`--no-browser`(ブラウザを開かない)、`--host`。
- **データ:** 生成した画像、SQLite、画面で保存した API キー(`secrets.json`)は `data/` にできる。バックアップや削除はこのディレクトリごと行う。中の画像ファイルを直接消したり動かしたりしない(画像が表示できなくなる。削除は画面から。[configuration.md](configuration.md))。

環境変数での設定(API キー、接続先、保存先、タイムアウトなど)は [configuration.md](configuration.md) にまとめてある。通常は設定しなくてよい。

## 注意事項

- **既定では認証がない。** 既定では `127.0.0.1` だけで待ち受け、同じ PC からしか開けない。複数人で使う場合は、管理者設定の「認証」で OIDC の接続(Google、Keycloak など)と管理者のメールを設定し、テストログインに成功してから認証を有効にすると、ログインが必要になる(再起動は要らない)。管理者のメールに載せた人だけが API キーなどの管理者設定を変えられる。`.env` で設定することもでき、誰もログインできなくなったときは `.env` に `AUTH_MODE=none` を書いて再起動すれば一時的に無効にできる。手順は [auth.md](auth.md)。
- **別の端末から使う場合は、SSH のポートフォワードを使う。** 例: `ssh -L 8000:127.0.0.1:8000 <サーバー>`。`--host 0.0.0.0` で LAN に公開すると、同じネットワークの誰でも、登録したキーで画像を生成したり、キーを差し替えたりできる。
- **API キーは `data/secrets.json` に平文で保存される。** `data/` を他人と共有しない。
- **ComfyUI Desktop の既定のポートは 8000 で、GAKEI と重なる。** 両方を使うときは、GAKEI を `--port 8792` などで起動する。
