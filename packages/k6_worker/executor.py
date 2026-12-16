import os
import re
import asyncio
import shutil
import tempfile
from datetime import datetime, timezone
from dotenv import load_dotenv

# Shared Supabase singleton — uses env vars, no hardcoded keys
from db.supabase_client import get_supabase, BUCKET_TEST_SCRIPTS, BUCKET_K6_RESULTS

from .db import update_test_run

load_dotenv()


K6_TIMEOUT_SECONDS = int(os.getenv("K6_TIMEOUT_SECONDS", "3600"))


async def execute_k6_run(test_run_id: int, storage_path: str, script_name: str, app_id: int, script_id: int):
    # Private, unpredictable work dir (0700) instead of a guessable /tmp path.
    run_dir = tempfile.mkdtemp(prefix=f"k6_{int(test_run_id)}_")
    scripts_dir = os.path.join(run_dir, "scripts")
    results_dir = os.path.join(run_dir, "results")
    os.makedirs(scripts_dir, exist_ok=True)
    os.makedirs(results_dir, exist_ok=True)

    # script_name originates from a user upload: never let it choose the path
    # (e.g. "../../etc/cron.d/x"). Only the sanitised base name is used.
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", os.path.basename(script_name or "")).lstrip(".") or "script.js"
    local_script = os.path.join(scripts_dir, safe_name)
    local_result = os.path.join(results_dir, "result.json")

    try:
        # Step 1 — Mark as running
        await update_test_run(test_run_id, status="running", start_time=datetime.now(timezone.utc))
        print(f"[Run {test_run_id}] Status → running")

        # Step 2 — Download script
        print(f"[Run {test_run_id}] Downloading from bucket='{BUCKET_TEST_SCRIPTS}' path='{storage_path}'")
        client = get_supabase()

        try:
            data = await asyncio.to_thread(client.storage.from_(BUCKET_TEST_SCRIPTS).download, storage_path)
        except Exception as e:
            raise RuntimeError(f"Download failed — bucket='{BUCKET_TEST_SCRIPTS}' path='{storage_path}' error={e}")

        with open(local_script, "wb") as f:
            f.write(data)
        print(f"[Run {test_run_id}] Script saved ({len(data)} bytes)")

        # Step 3 — Run k6
        print(f"[Run {test_run_id}] Starting k6")
        process = await asyncio.create_subprocess_exec(
            "k6",
            "run",
            "--out",
            f"json={local_result}",
            local_script,
            stdout=asyncio.subprocess.PIPE,
            # Merge stderr into the stream we drain. With a separate, undrained
            # stderr pipe k6 blocks once the OS buffer fills and the run hangs.
            stderr=asyncio.subprocess.STDOUT,
        )

        tail: list[str] = []  # last lines, kept for the failure message

        async def stream_output():
            async for line in process.stdout:
                decoded = line.decode(errors="replace").rstrip()
                if decoded:
                    print(f"[Run {test_run_id}] k6: {decoded}")
                    tail.append(decoded)
                    del tail[:-20]

        try:
            await asyncio.wait_for(asyncio.gather(stream_output(), process.wait()), timeout=K6_TIMEOUT_SECONDS)
        except asyncio.TimeoutError:
            process.kill()
            await process.wait()
            raise RuntimeError(f"k6 timed out after {K6_TIMEOUT_SECONDS}s")

        if process.returncode != 0:
            raise RuntimeError(f"k6 exited with code {process.returncode}:\n" + "\n".join(tail))

        # Step 4 — Verify result
        if not os.path.exists(local_result):
            raise FileNotFoundError("k6 did not produce result.json")

        # Step 5 — Upload result
        remote_result_path = f"{app_id}/{script_id}/{test_run_id}_result.json"
        print(f"[Run {test_run_id}] Uploading result → {remote_result_path}")
        with open(local_result, "rb") as f:
            try:
                await asyncio.to_thread(
                    client.storage.from_(BUCKET_K6_RESULTS).upload,
                    path=remote_result_path,
                    file=f.read(),
                    # Retried runs would otherwise fail on "already exists".
                    file_options={"content-type": "application/json", "upsert": "true"},
                )
            except Exception as e:
                raise RuntimeError(f"Result upload failed: {e}")

        # Step 6 — Mark completed
        await update_test_run(
            test_run_id, status="completed", end_time=datetime.now(timezone.utc), result_file_path=remote_result_path
        )
        print(f"[Run {test_run_id}] Status → completed")

    except Exception as e:
        print(f"[Run {test_run_id}] FAILED: {e}")
        try:
            await update_test_run(test_run_id, status="failed", end_time=datetime.now(timezone.utc))
        except Exception as db_err:
            print(f"[Run {test_run_id}] DB update also failed: {db_err}")

    finally:
        shutil.rmtree(run_dir, ignore_errors=True)
        print(f"[Run {test_run_id}] Cleaned up {run_dir}")
