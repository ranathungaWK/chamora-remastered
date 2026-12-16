import logging
from datetime import datetime, timezone
from io import BytesIO

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from fastapi import HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from db.models import TestScript, Application, TestRun
from db.supabase_client import get_supabase, BUCKET_K6_RESULTS
from services.common.security import safe_filename
from services.test_script_registration.service import assert_application_owner, store_script
from packages.k6_worker.producer import publish_load_test_job

logger = logging.getLogger(__name__)


async def get_scripts_for_application(
    db: AsyncSession,
    application_id: int,
    user_id: int,
) -> list[TestScript]:
    await assert_application_owner(db, application_id, user_id)
    result = await db.execute(select(TestScript).where(TestScript.application_id == application_id))
    return result.scalars().all()


async def get_test_runs_for_script(
    db: AsyncSession,
    script_id: int,
    user_id: int,
) -> list[TestRun]:
    owned = await db.scalar(
        select(TestScript.id)
        .join(Application, TestScript.application_id == Application.id)
        .where(TestScript.id == script_id, Application.user_id == user_id)
    )
    if owned is None:
        raise HTTPException(status_code=404, detail="Test script not found or unauthorized.")
    result = await db.execute(
        select(TestRun).where(TestRun.test_script_id == script_id).order_by(TestRun.start_time.desc())
    )
    return result.scalars().all()


async def upload_script(db: AsyncSession, app_id: int, file, user_id: int) -> TestScript:
    """Upload a .js k6 script to Supabase and register in DB"""
    await assert_application_owner(db, app_id, user_id)
    bucket_path, display_name = await store_script(app_id, file)

    script = TestScript(
        application_id=app_id,
        script_name=display_name,
        storage_path=bucket_path,
    )
    db.add(script)
    await db.commit()
    await db.refresh(script)
    return script


async def trigger_test_run(db: AsyncSession, script_id: int, user_id: int) -> TestRun:
    # Verify script belongs to this user
    script_result = await db.execute(
        select(TestScript).join(Application).where(TestScript.id == script_id, Application.user_id == user_id)
    )
    script = script_result.scalar_one_or_none()

    if not script:
        raise HTTPException(status_code=404, detail="Test script not found or unauthorized.")

    # Create TestRun with status "queued"
    test_run = TestRun(
        test_script_id=script_id,
        status="queued",
        start_time=datetime.now(timezone.utc),
        end_time=None,
        result_file_path=None,
    )
    db.add(test_run)
    await db.commit()
    await db.refresh(test_run)

    # Publish to Kafka
    try:
        await publish_load_test_job(
            test_run_id=test_run.id,
            storage_path=script.storage_path,
            script_name=script.script_name,
            app_id=script.application_id,
            script_id=script.id,
        )
        logger.info(f"Job {test_run.id} published to Kafka")
    except Exception as e:
        logger.error(f"Failed to publish job {test_run.id}: {e}")
        test_run.status = "failed"
        await db.commit()
        raise HTTPException(status_code=503, detail="Failed to queue the test run. Please try again.") from None

    return test_run


async def download_latest_result_for_script(db: AsyncSession, script_id: int, user_id: int):
    script_result = await db.execute(
        select(TestScript).join(Application).where(TestScript.id == script_id, Application.user_id == user_id)
    )
    script = script_result.scalar_one_or_none()

    if not script:
        raise HTTPException(status_code=404, detail="Test script not found or unauthorized.")

    run_result = await db.execute(
        select(TestRun)
        .where(TestRun.test_script_id == script_id, TestRun.status == "completed", TestRun.result_file_path.isnot(None))
        .order_by(TestRun.end_time.desc().nullslast(), TestRun.start_time.desc())
    )
    test_run = run_result.scalars().first()

    if not test_run or not test_run.result_file_path:
        raise HTTPException(status_code=404, detail="No completed result file is available for this script.")

    try:
        data = await run_in_threadpool(
            get_supabase().storage.from_(BUCKET_K6_RESULTS).download, test_run.result_file_path
        )
    except Exception as exc:
        if "not found" in str(exc).lower():
            raise HTTPException(status_code=404, detail="The result file for this run is no longer stored.") from None
        logger.exception("Result download failed (script_id=%s)", script_id)
        raise HTTPException(status_code=502, detail="Failed to download result file.") from None

    file_name = safe_filename(test_run.result_file_path.split("/")[-1], f"script-{script_id}-result.json")
    headers = {"Content-Disposition": f'attachment; filename="{file_name}"'}
    return StreamingResponse(BytesIO(data), media_type="application/json", headers=headers)
