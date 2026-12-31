"""Run execution. Implements "the queue is the run table itself" (ADR-0005) with in-process asyncio
tasks (the local MVP runs inside the api process instead of a separate worker; see ADR-0008).

ADR-0013: each provider has one execution lane (an asyncio task), so that a ComfyUI Run that takes
minutes on the GPU does not hold up OpenAI Runs.

ADR-0065: the lane of a provider with `supports_parallel_runs` (OpenAI) executes Runs in parallel
within the limits set by the admin. Picking is fair between users, and the lane waits and resends on
a 429. Lanes of other providers execute one Run at a time.

Status transitions are queued -> running -> succeeded | failed | canceled. Only run.status /
started_at / finished_at / error_* / usage / provider_request_id / text_outputs may be updated
(text_outputs only once, on success; ADR-0030).
"""

from __future__ import annotations

import asyncio
import itertools
import logging
import random
import shutil
import uuid
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING

from sqlalchemy import func, select, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.orm import Session, sessionmaker

from app.domain import asset_groups as asset_groups_domain
from app.domain import assets as assets_domain
from app.domain import content_withholding, run_limits
from app.domain.models import (
    Asset,
    AssetKind,
    ComfyWorkflow,
    Run,
    RunInput,
    RunInputRole,
    RunStatus,
)
from app.domain.storage import AssetStore
from app.domain.text_safety import (
    internal_error_text,
    sanitize_external,
    sanitize_external_text,
    sanitize_external_text_or_none,
)
from app.i18n import t
from app.mods import events as mods_events
from app.mods.api import AI_BEFORE_SEND, Actor, BeforeSendSubject
from app.mods.runtime import Denial
from app.providers.base import (
    ImageProvider,
    InputImage,
    ProgressCallback,
    ProgressEvent,
    ProviderError,
    ProviderRateLimitedError,
    RunRequest,
    RunResult,
    StepProgressEvent,
)
from app.providers.registry import ProviderRegistry
from app.worker.progress import ProgressBus
from app.worker.rate_gate import WINDOW_SECONDS, RateGate

if TYPE_CHECKING:
    from app.mods.runtime import ModRuntime
    from app.worker.annotator import Annotator
    from app.worker.embedder import Embedder
    from app.worker.focal import FocalPointWorker

logger = logging.getLogger(__name__)

_POLL_INTERVAL_SECONDS = 1.0

# failed の記録が DB の都合(書き込みが混んで待ち時間を超えた、接続が切れた、接続プールが空かない)で
# 失敗したときの、やり直しまでの間隔(秒)。使い切ったら最後の値で繰り返す。
_RECORD_RETRY_DELAYS_SECONDS: tuple[float, ...] = (1.0, 2.0, 5.0, 10.0, 30.0)
_TRANSIENT_DB_ERRORS = (DBAPIError, PoolTimeoutError)

# Delay before resending after a 429 without `Retry-After`, in seconds. Doubles up to the maximum.
_RATE_LIMIT_FIRST_DELAY_SECONDS = 5.0
_RATE_LIMIT_MAX_DELAY_SECONDS = 60.0
# Fail the Run if it is still rejected this long after the first 429.
_RATE_LIMIT_GIVE_UP_SECONDS = 600.0
_RESEND_POLL_SECONDS = 0.5

# How many outputs are ingested at once (decoding 4K images and making derivatives), so that
# parallel Runs finishing together do not use too much memory.
_MAX_CONCURRENT_INGESTS = 2


def _utcnow() -> datetime:
    return datetime.now(UTC)


def reset_interrupted_runs(session_factory: sessionmaker, mods: ModRuntime | None = None) -> int:
    """起動時に呼ぶ。`running` のままの行は再開せず `failed` + `interrupted` にする。

    (本線では `queued` に戻して再試行するが、ローカルMVPでは `--reload` での頻繁な再起動中に
    気付かないうちに課金されるのを避けるため、ADR-0008 の方針どおり failed にする。)
    """
    with session_factory() as session:
        rows = session.execute(select(Run).where(Run.status == RunStatus.RUNNING)).scalars().all()
        now = _utcnow()
        for row in rows:
            row.status = RunStatus.FAILED
            row.error_code = "interrupted"
            row.error_message = t("worker.interruptedByRestart")
            row.finished_at = now
            if mods is not None:
                mods.enqueue_run_finished(session, row)
        session.commit()
        return len(rows)


def mark_unregistered_provider_runs_failed(
    session_factory: sessionmaker, known_providers: set[str], mods: ModRuntime | None = None
) -> int:
    """起動時に呼ぶ。登録されていない provider の `queued` な Run を
    `failed` + `providerUnavailable` にする(ADR-0013)。

    (ComfyUI が無効化された、または FAKE_PROVIDER を変えた後に前回投入した Run が
    残っているケースなど。)
    """
    with session_factory() as session:
        rows = session.execute(select(Run).where(Run.status == RunStatus.QUEUED)).scalars().all()
        now = _utcnow()
        count = 0
        for row in rows:
            if row.provider in known_providers:
                continue
            row.status = RunStatus.FAILED
            row.error_code = "providerUnavailable"
            row.error_message = t("worker.providerNotRegistered", provider=row.provider)
            row.finished_at = now
            if mods is not None:
                mods.enqueue_run_finished(session, row)
            count += 1
        session.commit()
        return count


def _pick_and_start_run(session_factory: sessionmaker, provider_name: str) -> Run | None:
    """`queued` かつ `provider == provider_name` を1件、古い順に取って `running` にする。

    競合(cancel との同時実行)に備え、UPDATE の WHERE に status='queued' を含めて
    再確認する。0件しか更新できなければ、他の処理が先に状態を変えたとみなして諦める。
    """
    with session_factory() as session:
        candidate = session.execute(
            select(Run)
            .where(Run.status == RunStatus.QUEUED, Run.provider == provider_name)
            .order_by(Run.queued_at.asc(), Run.id.asc())
            .limit(1)
        ).scalar_one_or_none()
        if candidate is None:
            return None

        return _start_run(session, candidate.id)


def _start_run(session: Session, run_id: uuid.UUID) -> Run | None:
    """Move a `queued` Run to `running`. None if something else changed its status first."""
    result = session.execute(
        update(Run)
        .where(Run.id == run_id, Run.status == RunStatus.QUEUED)
        .values(status=RunStatus.RUNNING, started_at=_utcnow())
    )
    session.commit()
    if result.rowcount == 0:
        return None
    return session.get(Run, run_id, populate_existing=True)


def _pick_and_start_parallel_run(
    session_factory: sessionmaker,
    provider_name: str,
    gate: RateGate,
    running_by_user: Mapping[uuid.UUID | None, int],
    last_started: Mapping[uuid.UUID | None, int],
) -> Run | None:
    """Move the next Run to `running` if the limits have room (ADR-0065 section 3).

    Users with fewer running Runs go first, then those who started one least recently; within a
    user, oldest first. A Run whose model has no room is skipped so that Runs using other pools can
    start. A pool that made a Run wait is not given to the Runs behind it, so a Run with many images
    is not overtaken forever by smaller ones.
    """
    with session_factory() as session:
        limits = run_limits.get_run_limits(session)
        if sum(running_by_user.values()) >= limits.max_concurrent:
            return None
        # Runs of the same user and model go oldest first, so only the head of each is needed.
        position = (
            func.row_number()
            .over(
                partition_by=(Run.created_by_user_id, Run.model),
                order_by=(Run.queued_at.asc(), Run.id.asc()),
            )
            .label("position")
        )
        heads = (
            select(Run.id, position)
            .where(Run.status == RunStatus.QUEUED, Run.provider == provider_name)
            .subquery()
        )
        rows = session.execute(
            select(Run.id, Run.created_by_user_id, Run.model, Run.params)
            .join(heads, heads.c.id == Run.id)
            .where(heads.c.position == 1)
            .order_by(Run.queued_at.asc(), Run.id.asc())
        ).all()
        rows = sorted(
            rows,
            key=lambda row: (
                running_by_user.get(row.created_by_user_id, 0),
                last_started.get(row.created_by_user_id, 0),
            ),
        )
        reserved = gate.reserved_pools(limits)
        for row in rows:
            if not gate.can_start(row.model) or not reserved.isdisjoint(limits.pools(row.model)):
                continue
            images = run_limits.image_count(row.params)
            full = gate.full_pools(limits, row.model, images)
            if full:
                reserved.update(full)
                continue
            run = _start_run(session, row.id)
            if run is not None:
                gate.record((run.id, 0), run.model, images)
                return run
        return None


def _recently_started(
    session_factory: sessionmaker, provider_name: str
) -> list[tuple[uuid.UUID, str, int, float]]:
    """(id, model, images, seconds ago) of the Runs started in the last 60 seconds, to count what
    was sent before a restart."""
    now = _utcnow()
    with session_factory() as session:
        rows = session.execute(
            select(Run.id, Run.model, Run.params, Run.started_at).where(
                Run.provider == provider_name,
                Run.started_at > now - timedelta(seconds=WINDOW_SECONDS),
            )
        ).all()
    return [
        (
            row.id,
            row.model,
            run_limits.image_count(row.params),
            max(0.0, (now - row.started_at).total_seconds()),
        )
        for row in rows
    ]


def _load_inputs(
    session_factory: sessionmaker, store: AssetStore, run_id: uuid.UUID
) -> list[InputImage]:
    with session_factory() as session:
        rows = (
            session.execute(
                select(RunInput).where(RunInput.run_id == run_id).order_by(RunInput.position)
            )
            .scalars()
            .all()
        )
        inputs: list[InputImage] = []
        for run_input in rows:
            # provider に渡すのは image / mask / markup のみ。reference は参照表示専用。
            if run_input.role not in (RunInputRole.IMAGE, RunInputRole.MASK, RunInputRole.MARKUP):
                continue
            asset = session.get(Asset, run_input.asset_id)
            assert asset is not None
            data = store.read(asset.blob_key)
            inputs.append(
                InputImage(
                    role=run_input.role, position=run_input.position, data=data, mime=asset.mime
                )
            )
        return inputs


def _blocked_input_message(session_factory: sessionmaker, run_id: uuid.UUID) -> str | None:
    """入力に `deny` の判定を受けた・画像を残さなかった Asset があれば、その理由の文。"""
    with session_factory() as session:
        asset_ids = list(
            session.execute(select(RunInput.asset_id).where(RunInput.run_id == run_id))
            .scalars()
            .all()
        )
        blocked = content_withholding.blocked_asset_ids(session, asset_ids)
        if not blocked:
            return None
        first = next(asset_id for asset_id in asset_ids if asset_id in blocked)
        return t("mods.inputDenied", id=first)


def _ip_denied_message(session_factory: sessionmaker, run_id: uuid.UUID) -> str | None:
    """IP 素材と派生物の入力を、実行する直前にもう一度確かめる(ADR-0059 5章。Run を作った後に
    許可が切れた・取り消された・IP が止まった場合)。使えなければ理由の文を返し、証跡に残す。"""
    from app.auth.identity import CurrentUser
    from app.domain import audit, ip_usage
    from app.domain.models import AppUser

    with session_factory() as session:
        run = session.get(Run, run_id)
        if run is None:
            return None
        input_ids = list(
            session.execute(select(RunInput.asset_id).where(RunInput.run_id == run_id))
            .scalars()
            .all()
        )
        if not ip_usage.ip_ids_of(session, input_ids):
            return None
        app_user = session.get(AppUser, run.created_by_user_id) if run.created_by_user_id else None
        viewer = (
            CurrentUser(
                id=app_user.id,
                name=app_user.name,
                email=app_user.email,
                role=app_user.role,  # type: ignore[arg-type]
            )
            if app_user is not None
            else None
        )
        try:
            if viewer is None:
                raise ip_usage.IpUseError("ip.noGrant", name="")
            ip_usage.plan_use(
                session,
                viewer,
                input_ids,
                ip_usage.declaration_of_run(session, run_id),
                locality=ip_usage.run_locality(session, None, run.provider, run.model),
            )
        except ip_usage.IpUseError as e:
            audit.record_now(
                session,
                viewer,
                "ip.denied",
                ip_id=e.ip_id,
                target_type="run",
                target_id=run_id,
                detail={"reason": e.key, "at": "execute"},
            )
            return t(e.key, **e.params)
        return None


def _save_partial(partial_dir: Path, index: int, data: bytes) -> None:
    partial_dir.mkdir(parents=True, exist_ok=True)
    (partial_dir / f"{index}.png").write_bytes(data)


def _cleanup_partial_dir(partial_dir: Path) -> None:
    if partial_dir.exists():
        shutil.rmtree(partial_dir, ignore_errors=True)


def _storage_model_label(session: Session, run: Run) -> str:
    """原本の保存先フォルダに使うモデル名(ADR-0026 1章)。

    ComfyUI の Run の `model` はワークフローの id なので、保存する時点のワークフロー名を
    `comfy_workflow` から引く(論理削除済みでも名前は残っている)。行が無ければ Run の
    params に記録した名前、それも無ければ id をそのまま使う。
    """
    if run.provider != "comfyui":
        return run.model
    try:
        workflow = session.get(ComfyWorkflow, uuid.UUID(run.model))
    except ValueError:
        workflow = None
    if workflow is not None:
        return workflow.name
    recorded = (run.params or {}).get("comfyui_workflow")
    if isinstance(recorded, dict) and isinstance(recorded.get("name"), str):
        return recorded["name"]
    return run.model


def _finish_run_succeeded(
    session_factory: sessionmaker,
    store: AssetStore,
    run_id: uuid.UUID,
    result,
    annotator: Annotator | None = None,
    embedder: Embedder | None = None,
    focal_worker: FocalPointWorker | None = None,
    mods: ModRuntime | None = None,
) -> list[uuid.UUID]:
    """出力を取り込んで Run を成功にする。`annotator` があれば、取り込み時の自動推定
    (ADR-0024 4章)と埋め込み(ADR-0033 5章)を、設定がオンのときだけ同じトランザクションで
    待ち行列に入れる。Mod の `asset.ingested` と `run.finished`(ADR-0051)も同じトランザクションで
    積む。"""
    from app.domain import ingest_hooks
    from app.mods.gate import judge_run_outputs

    queued = ingest_hooks.IngestQueued()
    # 形式と大きさの確認はメモリの中で先に済ませる(「判定を待つ」購読に、保存の前の出力を
    # 渡すため。ADR-0051 2章)。
    prepared = [
        assets_domain.prepare_image(output.data, AssetKind.GENERATED) for output in result.outputs
    ]
    with session_factory() as session:
        run = session.get(Run, run_id)
        assert run is not None

        # ADR-0051 2章: 「判定を待つ」購読があれば、出力をまとめて送って判定を待つ。`deny` の
        # 出力は原本を書かない。
        denials = judge_run_outputs(
            mods,
            session,
            run,
            prepared,
            usage=sanitize_external(result.usage) if isinstance(result.usage, dict) else None,
        )

        output_ids: list[uuid.UUID] = []
        storage_model = _storage_model_label(session, run)
        for index, (output, item) in enumerate(zip(result.outputs, prepared, strict=True)):
            asset = assets_domain.ingest(
                session,
                store,
                output.data,
                AssetKind.GENERATED,
                produced_by_run_id=run_id,
                output_index=index,
                created_by_user_id=run.created_by_user_id,
                provider=run.provider,
                model=storage_model,
                prepared=item,
                denial=denials.get(item.asset_id),
            )
            output_ids.append(asset.id)
            if annotator is not None:
                queued = queued | ingest_hooks.enqueue_after_ingest(
                    session, asset, annotator.settings, source="generated", mods=mods
                )
            else:
                queued = (
                    queued
                    | ingest_hooks.focal_targets(asset)
                    | ingest_hooks.mod_targets(session, asset, source="generated", mods=mods)
                )

        # ADR-0022: 生成時にグループが指定されていれば、取り込んだ出力を同じトランザクションで
        # そのグループに入れる(既に入っているものは無視)。実行までにグループが削除されて
        # いたら何もせず、Run は成功のままにする。
        if run.asset_group_id is not None and output_ids:
            group = asset_groups_domain.get_active_group_or_none(session, run.asset_group_id)
            if group is not None:
                # 実行者に見えるグループであることは Run の作成時に確かめ済み(ADR-0025)。
                asset_groups_domain.add_members(session, group, output_ids, viewer=None)

        run.status = RunStatus.SUCCEEDED
        run.finished_at = _utcnow()
        # プロバイダーの応答から来る値は外部由来なので、NUL などを除いてから保存する(ADR-0027)。
        run.usage = sanitize_external(result.usage)
        if result.text_outputs is not None:
            # None を代入すると JSON の null が入るので、無いときは触れない(SQL の NULL のまま)。
            run.text_outputs = sanitize_external(result.text_outputs)
        run.provider_request_id = sanitize_external_text_or_none(result.provider_request_id)
        # ADR-0045 4章: プロンプトの埋め込みも、自動実行がオンで対応するモデルなら待ち行列に
        # 入れる(最終プロンプトを書いた後に)。
        if embedder is not None and output_ids:
            from app.domain import prompt_embeddings

            if prompt_embeddings.enqueue_on_success(session, run, embedder.settings):
                queued = queued | ingest_hooks.IngestQueued(embedding=True)
        if mods is not None and mods.enqueue_run_finished(session, run):
            queued = queued | ingest_hooks.IngestQueued(mods=True)
        session.commit()
    ingest_hooks.notify_workers(
        queued, annotator=annotator, embedder=embedder, focal=focal_worker, mods=mods
    )
    return output_ids


def _finish_run_failed(
    session_factory: sessionmaker,
    run_id: uuid.UUID,
    error_code: str,
    error_message: str,
    provider_request_id: str | None,
    mods: ModRuntime | None = None,
) -> None:
    queued = False
    with session_factory() as session:
        run = session.get(Run, run_id)
        assert run is not None
        run.status = RunStatus.FAILED
        run.finished_at = _utcnow()
        # プロバイダーのエラーの文言は外部由来。NUL などを除いてから保存する(ADR-0027)。
        run.error_code = sanitize_external_text(error_code)
        run.error_message = sanitize_external_text(error_message)[:2000]
        if provider_request_id:
            run.provider_request_id = sanitize_external_text(provider_request_id)
        if mods is not None:
            queued = mods.enqueue_run_finished(session, run)
        session.commit()
    if queued and mods is not None:
        mods.notify()


def _runs_in_parallel(provider: ImageProvider | None) -> bool:
    return bool(getattr(provider, "supports_parallel_runs", False))


@dataclass
class _Lane:
    """Runs executing in one lane, and what is needed to be fair between users."""

    running: dict[asyncio.Task, uuid.UUID | None] = field(default_factory=dict)
    # When each user last started a Run (a larger number is more recent).
    last_started: dict[uuid.UUID | None, int] = field(default_factory=dict)
    started_count: int = 0

    def add(self, task: asyncio.Task, user_id: uuid.UUID | None) -> None:
        self.started_count += 1
        self.last_started[user_id] = self.started_count
        self.running[task] = user_id


class Runner:
    """lifespan で起動する asyncio タスク群。プロバイダーごとに1レーン持つ(ADR-0013)。"""

    def __init__(
        self,
        session_factory: sessionmaker,
        store: AssetStore,
        registry: ProviderRegistry,
        progress_bus: ProgressBus,
        data_dir: Path,
        *,
        annotator: Annotator | None = None,
        embedder: Embedder | None = None,
        focal_worker: FocalPointWorker | None = None,
        mods: ModRuntime | None = None,
    ) -> None:
        self.session_factory = session_factory
        self.mods = mods
        self.annotator = annotator
        self.embedder = embedder
        self.focal_worker = focal_worker
        self.store = store
        self.registry = registry
        self.progress_bus = progress_bus
        self.data_dir = data_dir
        self._wake_events: dict[str, asyncio.Event] = {
            name: asyncio.Event() for name in registry.providers
        }
        self._stop_event = asyncio.Event()
        # Per-minute records of the providers that run in parallel (ADR-0065).
        self._gates: dict[str, RateGate] = {}
        self._ingest_slots = asyncio.Semaphore(_MAX_CONCURRENT_INGESTS)
        self._tasks: list[asyncio.Task] = []
        self._event_loop: asyncio.AbstractEventLoop | None = None

    def notify(self) -> None:
        """新規 Run 投入時に呼ぶ。どのレーン宛かは分からないので、全レーンを起こす。

        同期エンドポイント(スレッド)からも呼ばれる。`asyncio.Event.set` はスレッドセーフでは
        なく、別のスレッドから呼ぶとイベントループが起きず、レーンは待ちの上限
        (`_POLL_INTERVAL_SECONDS`)まで寝たままになる。ループの外からは
        `call_soon_threadsafe` で渡す(annotator などの worker と同じ)。
        """
        loop = self._event_loop
        if loop is None or loop.is_closed():
            self._set_wake_events()
            return
        try:
            current = asyncio.get_running_loop()
        except RuntimeError:
            current = None
        if current is loop:
            self._set_wake_events()
        else:
            loop.call_soon_threadsafe(self._set_wake_events)

    def _set_wake_events(self) -> None:
        for event in self._wake_events.values():
            event.set()

    async def start(self) -> int:
        self._event_loop = asyncio.get_running_loop()
        reset_count = await asyncio.to_thread(
            reset_interrupted_runs, self.session_factory, self.mods
        )
        known_providers = set(self.registry.providers)
        await asyncio.to_thread(
            mark_unregistered_provider_runs_failed,
            self.session_factory,
            known_providers,
            self.mods,
        )
        if self.mods is not None:
            self.mods.notify()
        for name, provider in self.registry.providers.items():
            if not _runs_in_parallel(provider):
                continue
            recent = await asyncio.to_thread(_recently_started, self.session_factory, name)
            for run_id, model, images, age in recent:
                self._gate(name).record((run_id, 0), model, images, age=age)
        self._tasks = [
            asyncio.create_task(self._loop(name), name=f"gakei-runner-{name}")
            for name in self.registry.providers
        ]
        return reset_count

    def ensure_lane(self, provider_name: str) -> None:
        """`provider_name` 用の実行レーンが無ければ起動する(ADR-0013 7章)。

        起動時にレジストリに無かったプロバイダー(画面から接続した ComfyUI)向け。
        すでにレーンがあれば(切り離し後も、レーン自体は動いたままのため)何もせず、
        念のため起こすだけにする。
        """
        if provider_name not in self._wake_events:
            self._wake_events[provider_name] = asyncio.Event()

        task_name = f"gakei-runner-{provider_name}"
        if not any(t.get_name() == task_name and not t.done() for t in self._tasks):
            self._tasks.append(asyncio.create_task(self._loop(provider_name), name=task_name))

        self._wake_events[provider_name].set()

    async def stop(self) -> None:
        self._stop_event.set()
        for event in self._wake_events.values():
            event.set()
        for task in self._tasks:
            await task

    def _gate(self, provider_name: str) -> RateGate:
        return self._gates.setdefault(provider_name, RateGate())

    async def _loop(self, provider_name: str) -> None:
        wake_event = self._wake_events[provider_name]
        lane = _Lane()

        def finished(task: asyncio.Task) -> None:
            lane.running.pop(task, None)
            wake_event.set()

        while not self._stop_event.is_set():
            try:
                picked = await self._pick_next(provider_name, lane)
            except Exception:
                logger.exception(
                    "次に実行する run の取得に失敗しました(provider=%s)", provider_name
                )
                await asyncio.sleep(_POLL_INTERVAL_SECONDS)
                continue

            if picked is None:
                # 起こされてから消す(取り出しの最中に来た notify や stop を取りこぼさない。
                # 先に消すと、その間に来た合図が消え、待ちの上限まで寝てしまう)。
                if not self._stop_event.is_set():
                    try:
                        await asyncio.wait_for(wake_event.wait(), timeout=_POLL_INTERVAL_SECONDS)
                    except TimeoutError:
                        pass
                wake_event.clear()
                continue

            task = asyncio.create_task(
                self._run_picked(picked, provider_name), name=f"gakei-run-{picked.id}"
            )
            lane.add(task, picked.created_by_user_id)
            task.add_done_callback(finished)

        # After the stop signal, start nothing new and wait for the running ones to finish.
        if lane.running:
            await asyncio.gather(*lane.running, return_exceptions=True)

    async def _pick_next(self, provider_name: str, lane: _Lane) -> Run | None:
        if _runs_in_parallel(self.registry.get(provider_name)):
            return await asyncio.to_thread(
                _pick_and_start_parallel_run,
                self.session_factory,
                provider_name,
                self._gate(provider_name),
                Counter(lane.running.values()),
                dict(lane.last_started),
            )
        if lane.running:
            return None
        return await asyncio.to_thread(_pick_and_start_run, self.session_factory, provider_name)

    async def _run_picked(self, picked: Run, provider_name: str) -> None:
        # Look the provider up every time instead of caching it, so that replacing it (including
        # stubs in tests) applies to the next Run.
        provider = self.registry.get(provider_name)
        try:
            if provider is None:
                await self._mark_failed(
                    picked.id,
                    "providerUnavailable",
                    t("worker.providerNotRegistered", provider=provider_name),
                    None,
                )
                return
            await self._execute_run(picked, provider)
        except Exception:
            # Failures inside _execute_run are normally recorded as failed. This is the last resort
            # that logs anything that still leaks, without letting it out of the lane.
            logger.exception("Unexpected exception while processing run %s", picked.id)

    async def _send(
        self,
        run: Run,
        provider: ImageProvider,
        request: RunRequest,
        on_progress: ProgressCallback,
    ) -> RunResult:
        """Call the provider. On a 429, pause the model, wait, and resend (ADR-0065 section 4)."""
        if not _runs_in_parallel(provider):
            return await provider.execute(request, on_progress)
        gate = self._gate(run.provider)
        images = run_limits.image_count(run.params)
        # Checks before sending can take a while, so move the time from picking to sending.
        gate.record((run.id, 0), run.model, images)
        give_up_at: float | None = None
        for attempt in itertools.count():
            try:
                return await provider.execute(request, on_progress)
            except ProviderRateLimitedError as e:
                if give_up_at is None:
                    give_up_at = gate.now() + _RATE_LIMIT_GIVE_UP_SECONDS
                delay = e.retry_after
                if delay is None:
                    delay = min(
                        _RATE_LIMIT_FIRST_DELAY_SECONDS * 2 ** min(attempt, 10),
                        _RATE_LIMIT_MAX_DELAY_SECONDS,
                    ) * random.uniform(1.0, 1.25)
                if gate.now() + delay > give_up_at:
                    raise
                logger.info(
                    "run %s got a 429. Pausing %s for %.1f s before resending (attempt %d)",
                    run.id,
                    run.model,
                    delay,
                    attempt + 1,
                )
                gate.pause(run.model, delay)
                if not await self._wait_to_resend(
                    gate, (run.id, attempt + 1), run.model, images, give_up_at
                ):
                    raise
        raise AssertionError("unreachable")

    async def _wait_to_resend(
        self, gate: RateGate, key: tuple[uuid.UUID, int], model: str, images: int, give_up_at: float
    ) -> bool:
        """Wait until resending is allowed. False on timeout or the stop signal."""

        def load_limits() -> run_limits.RunLimits:
            with self.session_factory() as session:
                return run_limits.get_run_limits(session)

        with gate.waiting(model):
            while True:
                if await self._stopped_within(_RESEND_POLL_SECONDS):
                    return False
                if not gate.is_paused(model) and gate.try_resend(
                    await asyncio.to_thread(load_limits), key, model, images
                ):
                    return True
                if gate.now() >= give_up_at:
                    return False

    async def _execute_run(self, run: Run, provider: ImageProvider) -> None:
        await self.progress_bus.publish(run.id, {"type": "status", "status": "running"})

        partial_dir = self.data_dir / "tmp" / "partial" / str(run.id)
        partial_counter = itertools.count()

        async def on_progress(event: ProgressEvent) -> None:
            if isinstance(event, StepProgressEvent):
                await self.progress_bus.publish(
                    run.id,
                    {
                        "type": "progress",
                        "value": event.value,
                        "max": event.max,
                        "node": event.node,
                    },
                )
                return

            index = next(partial_counter)
            await asyncio.to_thread(_save_partial, partial_dir, index, event.data)
            await self.progress_bus.publish(
                run.id,
                {
                    "type": "partial",
                    "index": index,
                    "output_index": event.output_index,
                    "partial_index": event.partial_index,
                },
            )

        sent = False
        try:
            # ADR-0051 4章: `deny` の判定を受けた・画像を残さなかった入力があれば、送る前の
            # チェック(`ai.before_send`)を呼ぶ前に断る(Run を作った後に判定が届いた場合)。
            blocked = await asyncio.to_thread(_blocked_input_message, self.session_factory, run.id)
            if blocked is not None:
                await self._mark_failed(run.id, "hook_denied", blocked, None)
                return
            # ADR-0059 5章: IP の入力は、実行の直前にも許可と条件を確かめる。
            ip_denied = await asyncio.to_thread(_ip_denied_message, self.session_factory, run.id)
            if ip_denied is not None:
                await self._mark_failed(run.id, "ip_denied", ip_denied, None)
                return
            # 入力読み込み・実行・出力の ingest のどこで失敗しても failed として記録する。
            inputs = await asyncio.to_thread(_load_inputs, self.session_factory, self.store, run.id)
            # ADR-0051 2章: 外部へ送る直前のチェック(`ai.before_send`、目的 `image_run`)。
            # 拒否されたら送らずに Run を failed にする。
            denial = await self._check_before_send(run)
            if denial is not None:
                await self._mark_failed(run.id, "hook_denied", denial.message, None)
                return
            request = RunRequest(
                run_id=run.id,
                operation=run.operation,
                model=run.model,
                prompt=run.prompt,
                params=run.params or {},
                inputs=inputs,
            )
            sent = True
            result = await self._send(run, provider, request, on_progress)
            async with self._ingest_slots:
                output_ids = await asyncio.to_thread(
                    _finish_run_succeeded,
                    self.session_factory,
                    self.store,
                    run.id,
                    result,
                    self.annotator,
                    self.embedder,
                    self.focal_worker,
                    self.mods,
                )
        except ProviderError as e:
            await self._mark_failed(run.id, e.code, e.message, e.request_id)
        except assets_domain.IngestError as e:
            # 出力の取り込みの検証(大きさ・形式)。文言は固定の i18n なので、そのまま見せる。
            logger.warning("run %s の出力を取り込めませんでした: %s", run.id, e)
            await self._mark_failed(run.id, "internalError", str(e), None)
        except Exception as e:  # noqa: BLE001 - どの段階の失敗もすべて記録する
            # 想定外の例外の文言(パスや接続先を含みうる)は画面に出さず、ログに残す(Issue #166)。
            logger.exception("run %s の処理中に予期しない例外が発生しました", run.id)
            await self._mark_failed(run.id, "internalError", internal_error_text(e), None)
        else:
            await self.progress_bus.publish(
                run.id,
                {
                    "type": "status",
                    "status": "succeeded",
                    "output_asset_ids": [str(i) for i in output_ids],
                },
            )
        finally:
            if not sent and _runs_in_parallel(provider):
                # Do not count a Run that ended without being sent.
                self._gate(run.provider).forget((run.id, 0))
            await asyncio.to_thread(_cleanup_partial_dir, partial_dir)

    async def _stopped_within(self, seconds: float) -> bool:
        """`seconds` 待つ。その間に停止の合図が来たら True(待ちを切り上げる)。"""
        try:
            await asyncio.wait_for(self._stop_event.wait(), timeout=seconds)
        except TimeoutError:
            return False
        return True

    async def _check_before_send(self, run: Run) -> Denial | None:
        """`ai.before_send` を呼ぶ(有効な購読が無ければ DB にも触れない)。"""
        mods = self.mods
        if mods is None or not mods.wants(
            AI_BEFORE_SEND, purpose="image_run", provider=run.provider
        ):
            return None

        def build() -> tuple[BeforeSendSubject, Actor | None]:
            with self.session_factory() as session:
                row = session.get(Run, run.id)
                assert row is not None
                return (
                    mods_events.image_run_subject(session, mods.settings, row),
                    mods_events.actor_for_user_id(session, row.created_by_user_id),
                )

        subject, actor = await asyncio.to_thread(build)
        return await mods.before_send(subject, actor=actor)

    async def _mark_failed(
        self,
        run_id: uuid.UUID,
        error_code: str,
        error_message: str,
        provider_request_id: str | None,
    ) -> None:
        """Run を failed として記録する。記録自体に失敗してもループは止めない。

        DB の都合の失敗(`_TRANSIENT_DB_ERRORS`)は、記録できるまでやり直す。記録しないまま次へ
        進むと、Run が `running` のまま残り、再起動するまで画面で「実行中」のままになる。DB に
        書けない間は次の Run を実行しても結果を残せないので、このレーンはここで待つ。停止の合図が
        来たらやめる(次の起動時に `reset_interrupted_runs` が failed にする)。
        """
        # SSE で送る値も、保存する値(`_finish_run_failed`)と揃える。
        error_code = sanitize_external_text(error_code)
        error_message = sanitize_external_text(error_message)
        attempt = 0
        while True:
            try:
                await asyncio.to_thread(
                    _finish_run_failed,
                    self.session_factory,
                    run_id,
                    error_code,
                    error_message,
                    provider_request_id,
                    self.mods,
                )
                break
            except _TRANSIENT_DB_ERRORS:
                delay = _RECORD_RETRY_DELAYS_SECONDS[
                    min(attempt, len(_RECORD_RETRY_DELAYS_SECONDS) - 1)
                ]
                attempt += 1
                logger.warning(
                    "run %s を failed として記録できませんでした。%s 秒後にやり直します(%d 回目)",
                    run_id,
                    delay,
                    attempt,
                    exc_info=attempt == 1,
                )
                if await self._stopped_within(delay):
                    return
            except Exception:
                logger.exception("run %s を failed として記録できませんでした", run_id)
                return

        await self.progress_bus.publish(
            run_id,
            {
                "type": "status",
                "status": "failed",
                "error_code": error_code,
                "error_message": error_message,
            },
        )
