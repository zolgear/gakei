"""ADR-0005: プロバイダー抽象化。`ImageProvider` プロトコルを1つだけ定義する。

パラメータは共通化せず、`capabilities()` が返す定義から UI のフォームを組み立てる。
値は検証後 `run.params` にそのまま保存する(プロバイダー固有の項目を列にしない)。

ADR-0013 で 複数プロバイダーの土台に対応: `label`/`availability`/`finalize_params` を
プロトコルに追加し、`RunInputMeta`/`RunDraft`(Run 作成の検証・確定に使う値)と
`StepProgressEvent`(ステップ進捗、ComfyUI 等)をここに集約した。
"""

from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Literal, NamedTuple, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

ParamType = Literal["enum", "int", "float", "bool", "text"]
OperationName = Literal["generate", "edit"]
# 領域の指示の四角の種類(ADR-0053 1章)。`app/domain/schemas.py` の `RegionKind` もこれを使う。
RegionKind = Literal["change", "add", "keep", "remove", "move"]
ALL_REGION_KINDS: tuple[RegionKind, ...] = ("change", "add", "keep", "remove", "move")
# 四角の渡し方(ADR-0053 5章)。
RegionsDelivery = Literal["image_and_text", "comfyui_bboxes", "markup"]


class ParamDef(BaseModel):
    """1つのパラメータの定義。UI のフォーム部品と、サーバー側検証の両方に使う。"""

    name: str
    type: ParamType
    label: str
    choices: list[str] | None = None
    choice_labels: dict[str, str] | None = None
    minimum: int | float | None = None
    maximum: int | float | None = None
    step: float | None = None  # float 用(UI のヒント。サーバーは検証しない)
    max_length: int | None = None  # text 用(サーバーで検証する)
    default: Any | None = None
    form_default: str | int | bool | None = None
    required: bool = False
    description: str = ""
    # UI に専用の入力欄を出す目印(seed: ランダム/固定の切り替えと乱数ボタン。ADR-0013。
    # segmented: 選択肢の少ない enum を、セレクトではなく全部の選択肢を並べたスイッチで出す)。
    widget: Literal["seed", "segmented"] | None = None
    # True: マスクがあるときだけ意味を持つ(SD WebUI の inpaint の項目。ADR-0038 2章)。マスクの
    # 無い Run で指定されたら 422。フォームはマスクが無い間は無効にする。None は False と同じ
    # (`widget` と同じく、使わないプロバイダーの定義に項目を増やさないため)。
    mask_only: bool | None = None


class IncompatiblePair(BaseModel):
    """同時に指定できないパラメータの組み合わせ。
    例: background=transparent と output_format=jpeg。
    """

    field_a: str
    value_a: str
    field_b: str
    value_b: str


class ConditionalParam(BaseModel):
    """特定のフィールドが特定の値のときだけ有効になるパラメータ(例: output_compression)。"""

    field: str
    depends_on_field: str
    depends_on_values: list[str]


class OutputSizeOperand(BaseModel):
    """出力の大きさを決める1つの値(ADR-0053 6章)。`param` があればフォームのその項目の値
    (未指定なら項目の既定値)、無ければ定数の `value`。"""

    param: str | None = None
    value: int | float | str | None = None


class OutputDimension(BaseModel):
    """出力の幅か高さの決まり方(ADR-0053 6章)。

    - `int`: 整数そのもの(`value`)。
    - `resolution_selector`: ComfyUI 本体の Resolution Selector の出力(`output` が 0 なら幅、
      1 なら高さ)。`aspect_ratio` / `megapixels` / `multiple` からノードと同じ式で計算する
      (`app/domain/comfy_output_size.py`)。
    """

    source: Literal["int", "resolution_selector"]
    value: OutputSizeOperand | None = None
    output: int | None = None
    aspect_ratio: OutputSizeOperand | None = None
    megapixels: OutputSizeOperand | None = None
    multiple: OutputSizeOperand | None = None


class OutputSizeRule(BaseModel):
    """出力の大きさの決まり方(ComfyUI のワークフロー。ADR-0053 6章)。フォームが今の値から
    白紙のキャンバスの大きさを計算するのに使う。"""

    width: OutputDimension
    height: OutputDimension


class OperationCapabilities(BaseModel):
    """generate / edit それぞれのパラメータ定義。"""

    operation: OperationName
    params: list[ParamDef]
    max_input_images: int = 0
    # edit に必要な image 入力の最小枚数。ComfyUI は画像の枠(スロット)の数が
    # そのまま最小=最大になる(ADR-0013 3節: 枠はすべて必須)。
    min_input_images: int = 1
    supports_mask: bool = False
    # mask が無いと実行できない(ComfyUI の inpaint ワークフローなど)。
    requires_mask: bool = False
    # 1枚目に重ねる透過の印(markup)を受けるか(GPT Image 2.5 / 2.6 の Edit)。受けるモデルでは、
    # スケッチの線を印で送る(ADR-0010、2026-11-05 追記)。受けなければ線を1枚目に焼き込む。
    supports_markup: bool = False
    # 領域の指示の四角(ADR-0053 5章)を受けるか。受けないプロバイダーではフォームに「領域」を
    # 出さず、`regions` を付けた Run を断る。
    supports_regions: bool = False
    # 四角の渡し方。`image_and_text` は、四角を描いた画像を入力に足し、指示を文でプロンプトに
    # 足す(OpenAI の Edit)。`comfyui_bboxes` は、ComfyUI の Create Bounding Boxes の `bboxes`
    # 入力に四角の要素の一覧を差し込む(ADR-0053 6章)。受けないときは null。
    regions_delivery: RegionsDelivery | None = None
    # 札で選べる四角の種類(ADR-0053 6章)。フォームはこれ以外の種類を出さず、サーバーはこれ以外の
    # 種類の四角を付けた Run を断る。四角を受けないときは空。
    regions_kinds: list[RegionKind] = Field(default_factory=list)
    # 四角ごとの参照画像を使えるか。使えなければフォームに参照画像の欄を出さず、サーバーは参照画像を
    # 付けた四角を断る。
    regions_reference_images: bool = False
    # 四角を付けるのに入力画像(主たる入力)が要るか。要らなければ、入力画像の無い Run では出力の
    # 大きさの白紙の上に四角を描き、座標は出力の大きさに対する割合になる(ADR-0053 6章)。
    regions_requires_input_image: bool = False
    # 出力の大きさの決まり方(ComfyUI の四角の差し込み先のノードの幅・高さ。ADR-0053 6章)。
    # 決められない、または使わないプロバイダーでは null(フォームは幅・高さの項目か出力サイズの
    # 設定から決める)。
    output_size: OutputSizeRule | None = None


class ModelCapabilities(BaseModel):
    model: str
    label: str
    description: str = ""
    quality_choices: list[str]
    operations: list[OperationCapabilities]


class SizeConstraints(BaseModel):
    multiple_of: int
    max_long_edge: int
    min_total_pixels: int
    max_total_pixels: int
    min_aspect_ratio: float
    max_aspect_ratio: float
    allow_auto: bool = True
    # フォームが倍数でない幅・高さを倍数に合わせるとき、切り捨てるか(True)、最も近い倍数に
    # 丸めるか(False)。SD WebUI は WebUI 自身が 8 の倍数に切り捨てて描くので、それに合わせて
    # 切り捨てる(ADR-0038 2章)。サーバーはどちらでも倍数でなければ 422 にする。
    round_down: bool = False


class ProviderCapabilities(BaseModel):
    """`GET /api/capabilities` の `providers[]` の1件がそのまま返す形。"""

    provider: str
    label: str  # 表示名("OpenAI", "Fake", "ComfyUI")
    models: list[ModelCapabilities]
    default_model: str
    default_size: str | None = None
    size: SizeConstraints | None = None  # None のプロバイダーは size パラメータを取らない
    # `output_format=gif` のときの、1コマの大きさの制約(ADR-0061 2章)。None なら GIF でも
    # `size` で検証する。
    gif_frame_size: SizeConstraints | None = None
    incompatible_pairs: list[IncompatiblePair] = Field(default_factory=list)
    conditional_params: list[ConditionalParam] = Field(default_factory=list)
    prompt_max_length: int = 32_000
    n_min: int = 1
    n_max: int = 10
    partial_images_min: int = 0
    partial_images_max: int = 3
    max_input_image_bytes: int = 50 * 1024 * 1024
    max_mask_bytes: int = 4 * 1024 * 1024
    max_input_images: int = 16


@dataclass
class RunInputMeta:
    """検証に必要な入力 Asset の情報(`app/domain/run_validation.py` が再エクスポートする)。"""

    asset_id: uuid.UUID
    role: str
    position: int
    width: int
    height: int
    sha256: str
    mime: str


@dataclass
class RunDraft:
    """検証済みの Run 作成要求。`ImageProvider.finalize_params` への入力。"""

    operation: OperationName
    model: str
    prompt: str
    params: dict[str, Any]
    inputs: list[RunInputMeta]
    # 領域の指示の四角(`app.domain.schemas.RegionBox` の一覧。番号の順)。渡し方が
    # `comfyui_bboxes` のときだけ入る(ADR-0053 6章。プロバイダーが差し込む)。`image_and_text`
    # では画像と文に変えて `inputs` と `prompt` に入れてあるので、ここは空。型は循環 import を
    # 避けて Any。
    regions: list[Any] = field(default_factory=list)


class InputImage(BaseModel):
    """execute に渡す入力画像の実体。"""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    # markup: 1枚目の入力に重ねる透過の印(ADR-0053 5章、2026-11-05 追記)。
    role: Literal["image", "mask", "markup"]
    position: int
    data: bytes
    mime: str


class RunRequest(BaseModel):
    """`ImageProvider.execute` への入力。値は API 層で検証済みの前提。"""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    run_id: uuid.UUID
    operation: OperationName
    model: str
    prompt: str
    params: dict[str, Any] = Field(default_factory=dict)
    inputs: list[InputImage] = Field(default_factory=list)


class RunOutputImage(BaseModel):
    """execute が返す1枚の出力画像。base64 は使わずバイト列のまま扱う。"""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    data: bytes
    mime: str


class RunResult(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    outputs: list[RunOutputImage]
    usage: dict[str, Any] | None = None
    provider_request_id: str | None = None
    # 実行時に作られたテキスト(ADR-0030。ComfyUI の最終プロンプトと、SD WebUI の出力ごとの
    # 展開後のプロンプト。ADR-0038 7章)。
    # `run.text_outputs` にそのまま書く。無ければ None。
    text_outputs: list[dict[str, Any]] | None = None


class PartialImageEvent(BaseModel):
    """途中経過画像の通知(`partial_images > 0` のとき)。Asset にはしない。"""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    output_index: int
    partial_index: int
    data: bytes
    mime: str = "image/png"


class StepProgressEvent(BaseModel):
    """ステップの進捗(value / max)。プレビュー画像は伴わない(ComfyUI 等)。"""

    value: int
    max: int
    node: str | None = None


ProgressEvent = PartialImageEvent | StepProgressEvent
ProgressCallback = Callable[[ProgressEvent], Awaitable[None]]


class ProviderError(Exception):
    """プロバイダー呼び出しの失敗。`run.error_code` にそのまま格納する。"""

    def __init__(self, code: str, message: str, request_id: str | None = None) -> None:
        self.code = code
        self.message = message
        self.request_id = request_id
        super().__init__(message)


class ProviderRateLimitedError(ProviderError):
    """A temporary rate limit (429). The runner waits and resends (ADR-0065 section 4).

    `retry_after` is the wait the server asked for, in seconds, or None if it did not say. Do not
    use this for errors that waiting cannot fix, such as running out of credit or budget.
    """

    def __init__(
        self, message: str, request_id: str | None = None, *, retry_after: float | None = None
    ) -> None:
        super().__init__("rateLimited", message, request_id)
        self.retry_after = retry_after


class ProviderUnavailableError(Exception):
    """プロバイダーが今使えない(接続できない等)。API 層で 409 にする。"""


class ImageProvider(Protocol):
    """ADR-0005 / ADR-0013 のプロバイダー抽象化。"""

    name: str
    label: str
    # 画面の設定(/api/settings/openai-key)と Run 作成時の事前チェック(ADR-0012)に使う。
    # 実 API を呼ぶプロバイダーは True、FakeProvider は False。
    requires_api_key: bool
    # 参考価格(app/domain/pricing.py)を表示してよいか。
    supports_pricing: bool
    # Whether Runs may execute in parallel within the limits in app/domain/run_limits.py
    # (ADR-0065). Treated as False when missing: one at a time, as for ComfyUI and SD WebUI, which
    # compete for the local GPU.
    supports_parallel_runs: bool

    def capabilities(self) -> ProviderCapabilities: ...

    def availability(self) -> tuple[bool, str | None]:
        """(使えるか, 使えない理由)。呼び出しのたびに評価する(キャッシュは実装側の責任)。"""
        ...

    def finalize_params(self, db: Session, draft: RunDraft) -> dict[str, Any]:
        """検証の後、INSERT の前に呼ぶ。戻り値がそのまま `run.params` になる。

        `RunValidationError`(422)と `ProviderUnavailableError`(409)を投げてよい。
        """
        ...

    def repeat_seed(self, first_params: dict[str, Any], index: int) -> int | None:
        """繰り返し回数(ADR-0042 2章)で、`index` 番目(0 始まり)の Run に使う seed。

        利用者が seed を指定したときだけ呼ぶ。`first_params` は1つ目の Run の
        `finalize_params` の戻り値。1回の枚数ぶん進め、範囲の上限を超えたら 0 から回す。
        seed を持たないプロバイダーは None を返す(`params` をそのまま使う)。
        """
        ...

    async def execute(self, run: RunRequest, on_progress: ProgressCallback) -> RunResult: ...


class ProviderStatusSnapshot(NamedTuple):
    """`GET /api/capabilities` の1件に載せる、待たずに分かる範囲の状態。

    `checking` は、外部のサーバーにまだ一度も問い合わせ終えていない(裏で確かめている)こと。
    そのあいだ SD WebUI・ComfyUI は `capabilities.models` が空で、`available` は False。OpenAI は
    モデルを絞らずに返す(接続先のモデル一覧を確かめている。ADR-0017 4章)。
    """

    capabilities: ProviderCapabilities
    available: bool
    unavailable_reason: str | None
    checking: bool


@runtime_checkable
class NonBlockingStatusProvider(Protocol):
    """外部のサーバーに問い合わせるプロバイダー(SD WebUI・ComfyUI・OpenAI)が持つ、待たない版。

    `GET /api/capabilities` はこれを使い、接続先が落ちていても待たない(手元の値を返し、
    古ければ裏で取り直す)。`capabilities()` / `availability()` は Run の作成などのために、
    これまでどおり古ければその場で問い合わせる。
    """

    def status_snapshot(self) -> ProviderStatusSnapshot: ...


def provider_status_snapshot(provider: ImageProvider) -> ProviderStatusSnapshot:
    """プロバイダーの状態を待たずに引く。待たない版を持たないもの(Fake)は、
    もともと外部に問い合わせないので、そのまま `capabilities()` / `availability()` を呼ぶ。"""
    if isinstance(provider, NonBlockingStatusProvider):
        return provider.status_snapshot()
    available, reason = provider.availability()
    return ProviderStatusSnapshot(provider.capabilities(), available, reason, False)
