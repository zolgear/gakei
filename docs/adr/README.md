# ADR 一覧

設計判断の記録(Architecture Decision Record)。ファイル名の番号と中身の `# ADR-000N` は一致している。

| ADR | ファイル | タイトル | 状態 |
|---|---|---|---|
| ADR-0001 | [0001-scope-and-non-goals.md](0001-scope-and-non-goals.md) | スコープと非ゴール | Accepted |
| ADR-0002 | [0002-tech-stack.md](0002-tech-stack.md) | 技術スタック(FastAPI + React SPA + PostgreSQL) | Proposed(Python / FastAPI は決定済み) |
| ADR-0003 | [0003-data-model-lineage.md](0003-data-model-lineage.md) | データモデル — Asset と Run による世代グラフ | Proposed |
| ADR-0004 | [0004-image-storage-and-delivery.md](0004-image-storage-and-delivery.md) | 画像の保存と配信(4K対応) | Proposed |
| ADR-0005 | [0005-provider-abstraction-and-jobs.md](0005-provider-abstraction-and-jobs.md) | プロバイダー抽象化とジョブ実行 | Proposed |
| ADR-0006 | [0006-auth-and-audit.md](0006-auth-and-audit.md) | 認証と証跡 | Proposed |
| ADR-0007 | [0007-hosting-azure.md](0007-hosting-azure.md) | ホスティング(Azure 日本リージョン) | Proposed(本文は未作成。Azure は決定済み) |
| ADR-0008 | [0008-local-mvp.md](0008-local-mvp.md) | ローカルMVP(OpenAI API 直 / ローカルFS + SQLite) | Proposed |
| ADR-0009 | [0009-studio-shell-prompt-sets-lineage-graph.md](0009-studio-shell-prompt-sets-lineage-graph.md) | スタジオの画面構成、プロンプトセット、系列グラフの前倒し | Proposed |
| ADR-0010 | [0010-sketch-input.md](0010-sketch-input.md) | スケッチ入力(GPT Image 2.5 の「Sketch」相当) | Proposed |
| ADR-0011 | [0011-license-and-publication.md](0011-license-and-publication.md) | ライセンスとソースの公開 | Proposed |
| ADR-0012 | [0012-easy-local-setup.md](0012-easy-local-setup.md) | 個人がローカルで手軽にセルフホストできるようにする | Proposed |
| ADR-0013 | [0013-comfyui-provider.md](0013-comfyui-provider.md) | ローカル ComfyUI をプロバイダーに加える | Proposed(実験的な機能として main に取り込み済み) |
| ADR-0014 | [0014-embedded-lineage-metadata.md](0014-embedded-lineage-metadata.md) | ダウンロードする PNG に系列情報を埋め込む | Proposed(main に取り込み済み) |
| ADR-0015 | [0015-i18n-english-ui.md](0015-i18n-english-ui.md) | 画面の多言語化(日本語と英語) | Proposed |
| ADR-0016 | [0016-docker-compose.md](0016-docker-compose.md) | Docker イメージと Compose ファイルを用意する | Proposed |
| ADR-0017 | [0017-openai-base-url-and-drop-provider.md](0017-openai-base-url-and-drop-provider.md) | OpenAI の接続先(Base URL)を変えられるようにし、`PROVIDER` 設定を廃止する | Proposed |
| ADR-0018 | [0018-embedded-generation-metadata.md](0018-embedded-generation-metadata.md) | 他のツールが画像に埋め込んだ生成メタ情報の表示 | Proposed |
| ADR-0019 | [0019-oidc-auth-and-admin-role.md](0019-oidc-auth-and-admin-role.md) | OIDC によるユーザー認証と Admin ロール(個人モードは既定のまま) | Proposed |
| ADR-0020 | [0020-user-avatar.md](0020-user-avatar.md) | ユーザーのアバター画像(アップロードと生成画像からの選択) | Proposed |
| ADR-0021 | [0021-release-and-container-image.md](0021-release-and-container-image.md) | リリース(バージョンとタグ)とコンテナイメージの公開 | Proposed |
| ADR-0022 | [0022-asset-groups.md](0022-asset-groups.md) | グループ(ストックの手動整理) | Proposed |
| ADR-0023 | [0023-mcp-server.md](0023-mcp-server.md) | MCP サーバー(外部の AI エージェントから GAKEI を操作する) | Proposed |
| ADR-0024 | [0024-auto-title-and-tags.md](0024-auto-title-and-tags.md) | タイトルとタグ(人の編集と、VLM・ONNX タガーによる自動付与) | Proposed |
| ADR-0025 | [0025-owner-only-visibility.md](0025-owner-only-visibility.md) | 認証モードでは本人のものだけを見せる(他人のプライバシーを守る) | Proposed |
| ADR-0026 | [0026-storage-directory-hierarchy.md](0026-storage-directory-hierarchy.md) | 原本をプロバイダー・モデル別のフォルダに保存する(ローカルFS) | Proposed |
| ADR-0027 | [0027-postgresql-option.md](0027-postgresql-option.md) | メタデータの DB に PostgreSQL も選べるようにする | Proposed |
| ADR-0028 | [0028-object-storage-option.md](0028-object-storage-option.md) | 画像の保存先に Azure Blob Storage と S3 互換ストレージも選べるようにする | Proposed |
| ADR-0029 | [0029-public-share-links.md](0029-public-share-links.md) | ログイン不要の共有リンク(画像1枚、または系列) | Proposed |
| ADR-0030 | [0030-comfyui-final-prompt.md](0030-comfyui-final-prompt.md) | ComfyUI の最終プロンプト(PE の出力)を Run に記録する | Proposed |
| ADR-0031 | [0031-settings-pages-and-save-rules.md](0031-settings-pages-and-save-rules.md) | 設定画面をページに分け、保存のしかたをページ単位で揃える | Proposed |
| ADR-0032 | [0032-llm-connections.md](0032-llm-connections.md) | LLM の接続先を、自動タイトル・タグから独立させる | Proposed |
| ADR-0033 | [0033-image-embeddings.md](0033-image-embeddings.md) | 画像の埋め込み(CLIP 系)で、文章での検索、似た画像、重複の検出、マップを作る | Proposed |
| ADR-0034 | [0034-auth-settings-in-admin-ui.md](0034-auth-settings-in-admin-ui.md) | 認証の設定を管理者設定の画面から行う | Proposed |
| ADR-0035 | [0035-hide-sketch-mask-in-stock.md](0035-hide-sketch-mask-in-stock.md) | スケッチとマスクをストックに出すかを選べるようにする(既定は出さない) | Proposed |
| ADR-0036 | [0036-derived-image-version.md](0036-derived-image-version.md) | 派生画像(サムネイル・カード・プレビュー)に版を持たせ、無ければその場で作る(2026-10-23: 長辺 1024px のカードを追加) | Proposed |
| ADR-0037 | [0037-lineage-export-import.md](0037-lineage-export-import.md) | 系列の持ち出し(ZIP)と、別の利用者・インスタンスへの取り込み | Proposed |
| ADR-0038 | [0038-sd-webui-provider.md](0038-sd-webui-provider.md) | Stable Diffusion WebUI(A1111 互換の API)をプロバイダーに加える | Proposed |
| ADR-0039 | [0039-prompt-tag-editing.md](0039-prompt-tag-editing.md) | プロンプトをタグで編集する(画像のタグのコピーと、タグ編集モード) | Proposed |
| ADR-0040 | [0040-parameter-sets.md](0040-parameter-sets.md) | パラメーターセット(生成の設定一式を名前を付けて保存し、フォームに読み込む) | Proposed |
| ADR-0041 | [0041-tag-dictionary.md](0041-tag-dictionary.md) | タグ辞書(タグの補完と日本語訳) | Proposed |
| ADR-0042 | [0042-repeat-runs.md](0042-repeat-runs.md) | 繰り返し回数(同じ設定の Run をまとめて積む) | Proposed |
| ADR-0043 | [0043-thumbnail-focal-point.md](0043-thumbnail-focal-point.md) | サムネイルの表示を顔の位置に寄せる(焦点の記録と object-position) | Proposed |
| ADR-0044 | [0044-embeddinggemma2.md](0044-embeddinggemma2.md) | 画像の埋め込みのモデルに EmbeddingGemma 2 を加える | Proposed |
| ADR-0045 | [0045-prompt-embeddings.md](0045-prompt-embeddings.md) | プロンプト(指示)の埋め込みで、Run を指示の意味で探す | Proposed |
| ADR-0046 | [0046-reconcile-storage.md](0046-reconcile-storage.md) | 画像を手で消した後に DB を合わせるメンテナンスのツール | Proposed |
| ADR-0047 | [0047-map-3d-and-in-map-search.md](0047-map-3d-and-in-map-search.md) | マップを立体で見せ、マップの中で意味検索する | Proposed |
| ADR-0048 | [0048-generation-assistant-chat.md](0048-generation-assistant-chat.md) | 生成のアシスタント(チャットでプロンプトとプロンプトセットを作る) | Proposed |
| ADR-0049 | [0049-content-rating.md](0049-content-rating.md) | 画像のレーティング(WD Tagger による判定と、一覧でのマスク) | Proposed |
| ADR-0050 | [0050-composite-input.md](0050-composite-input.md) | 入力画像の配置(複数の画像を移動・回転・拡大縮小して1枚の入力にする) | Proposed |
| ADR-0051 | [0051-mods-and-hooks.md](0051-mods-and-hooks.md) | Mod とフック(取り込み・AI へ送る前・生成後に、外部のシステムや手元の処理をつなぐ) | Accepted |
| ADR-0052 | [0052-comfyui-binding-map.md](0052-comfyui-binding-map.md) | ComfyUI ワークフローの読み取りと差し込み先の図 | Accepted |
| ADR-0053 | [0053-region-boxes.md](0053-region-boxes.md) | 領域の指示(入力画像に四角を描き、四角ごとに指示を書く。四角の検出は VLM) | Accepted |
| ADR-0054 | [0054-history-sort.md](0054-history-sort.md) | 履歴の並べ替え(日付・グループ・似た画像の順)と、規模が大きいときの古い順・グループで含める・除く・グループの先頭だけ | Proposed |
| ADR-0055 | [0055-favorites.md](0055-favorites.md) | お気に入り(履歴の画像に印を付け、印で絞り込む。`asset_mark` の最初の実装) | Proposed |
| ADR-0056 | [0056-group-suggestions.md](0056-group-suggestions.md) | グループの提案(画像の埋め込みで集まりを見つけ、グループにする案を出す) | Proposed |
| ADR-0057 | [0057-map-node-sampling.md](0057-map-node-sampling.md) | マップのノードの抽出(全体から均等に選ぶ) | Proposed |
| ADR-0058 | [0058-teams.md](0058-teams.md) | チーム(利用者の作業単位と代表者) | Proposed |
| ADR-0059 | [0059-ip-materials.md](0059-ip-materials.md) | IP 素材(預かった版権の素材の管理・利用の申告・記録・レポート) | Proposed |
| ADR-0060 | [0060-asset-lock.md](0060-asset-lock.md) | ロック(納品・共有・提出した画像と、その元を消せないようにする) | Proposed |
| ADR-0061 | [0061-animated-gif-output.md](0061-animated-gif-output.md) | アニメーション GIF の出力(GPT Image 2.6。原本は GIF のまま、派生は1コマ目、入力にはしない) | Proposed |
| ADR-0062 | [0062-svg-output.md](0062-svg-output.md) | SVG の出力(GPT Image 2.6。書き手のモデルを選ぶ、取り込みで無害化、派生は描いた画像、入力にはしない) | Proposed |
| ADR-0063 | [0063-llm-default-targets.md](0063-llm-default-targets.md) | LLM・VLM の既定の送り先(外部とローカルの2組を1か所で決め、画像の区分で使い分ける。機能ごとは任意の上書き) | Proposed |
| ADR-0064 | [0064-gemini-provider.md](0064-gemini-provider.md) | Gemini(Nano Banana 3)をプロバイダーに加える(既定は無効、段1は Generate と参照画像の Edit、`generateContent` で呼ぶ) | Proposed |
| ADR-0065 | [0065-parallel-runs.md](0065-parallel-runs.md) | OpenAI の Run を、レート制限の範囲で並べて実行する(同時実行数と、モデルごとの RPM / IPM) | Proposed |

新しい ADR は `00NN-<slug>.md` で足し、この表に行を加える。書式は [0017](0017-openai-base-url-and-drop-provider.md) を参考にする(Status、Date、Context、Decision、Options Considered、Trade-off Analysis、Consequences、Action Items)。
