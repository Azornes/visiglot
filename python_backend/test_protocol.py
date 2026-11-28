import base64
import io
import json
import struct
import subprocess
import sys
import tempfile
import threading
import time
import types
import unittest
import wave
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np

import server
from model_backend import model_cache, model_manager

BACKEND_PROTOCOL_CONTRACT = json.loads(
    (Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "backend-protocol-contract.json").read_text(
        encoding="utf-8"
    )
)
MODEL_OPERATION_RESULT_KEYS = set(BACKEND_PROTOCOL_CONTRACT["operationResult"])


class BackendProtocolTests(unittest.TestCase):
    def assert_protocol_shape(self, actual: object, expected: object, path: str = "contract") -> None:
        if isinstance(expected, dict):
            self.assertIsInstance(actual, dict, path)
            self.assertEqual(set(actual), set(expected), path)
            for key, expected_value in expected.items():
                self.assert_protocol_shape(actual[key], expected_value, f"{path}.{key}")  # type: ignore[index]
            return
        if isinstance(expected, list):
            self.assertIsInstance(actual, list, path)
            if expected:
                self.assertTrue(actual, path)
                self.assert_protocol_shape(actual[0], expected[0], f"{path}[0]")  # type: ignore[index]
            return
        self.assertIs(type(actual), type(expected), path)

    def test_shared_backend_protocol_contract_matches_python_views(self) -> None:
        manager = server.ModelManager()

        with patch.object(model_manager, "model_package_available", return_value=True), patch.object(
            model_manager, "cuda_available", return_value=False
        ):
            runtime = server.handle(manager, "runtime_status", {})
            backends = server.handle(manager, "list_backends", {})
            manifest = server.handle(manager, "backend_manifest", {})
            catalog = server.handle(manager, "model_catalog", {})
            inventory = server.handle(
                manager,
                "model_inventory",
                {"models": [{"backend": "whisper", "displayName": "Whisper", "modelPath": ""}]},
            )

        self.assert_protocol_shape(runtime, BACKEND_PROTOCOL_CONTRACT["runtimeStatus"])
        self.assert_protocol_shape(backends[0], BACKEND_PROTOCOL_CONTRACT["backendInfo"])
        self.assert_protocol_shape(manifest[0], BACKEND_PROTOCOL_CONTRACT["manifestItem"])
        self.assert_protocol_shape(catalog[0], BACKEND_PROTOCOL_CONTRACT["catalogItem"])
        self.assert_protocol_shape(inventory[0], BACKEND_PROTOCOL_CONTRACT["inventoryItem"])
        self.assertEqual(
            set(BACKEND_PROTOCOL_CONTRACT["operationResult"]),
            MODEL_OPERATION_RESULT_KEYS,
        )
        self.assertEqual(
            set(BACKEND_PROTOCOL_CONTRACT["jobStatus"]),
            {"jobId", "operation", "status", "progress", "progressPayload", "result", "error"},
        )
        self.assertEqual(
            BACKEND_PROTOCOL_CONTRACT["jsonlEnvelopes"][1],
            {"id": 8, "ok": False, "error": "Unknown command: unknown_command"},
        )

    def test_registry_describes_transcription_and_alignment_capabilities(self) -> None:
        manager = server.ModelManager()

        result = server.handle(manager, "list_backends", {})

        by_name = {item["backend"]: item for item in result}
        self.assertIn("qwen3-asr", by_name)
        self.assertIn("qwen3-forced-aligner", by_name)
        self.assertIn("whisper", by_name)
        self.assertIn("crisperwhisper", by_name)
        self.assertIn("dots-tts", by_name)
        self.assertIn("fish-speech", by_name)
        self.assertIn("voxcpm", by_name)
        self.assertEqual(by_name["qwen3-asr"]["capabilities"], ["transcribe"])
        self.assertEqual(by_name["qwen3-forced-aligner"]["capabilities"], ["align"])
        self.assertEqual(by_name["crisperwhisper"]["capabilities"], ["transcribe", "align"])
        self.assertEqual(by_name["dots-tts"]["capabilities"], ["synthesize"])
        self.assertEqual(by_name["fish-speech"]["capabilities"], ["synthesize"])
        self.assertEqual(by_name["voxcpm"]["capabilities"], ["synthesize"])

    def test_backend_manifest_exposes_declared_metadata_and_capabilities(self) -> None:
        manager = server.ModelManager()

        with patch.object(model_manager, "model_package_available", return_value=True), patch.object(
            model_manager, "cuda_available", return_value=False
        ):
            result = server.handle(manager, "backend_manifest", {})

        by_name = {item["backend"]: item for item in result}
        self.assertEqual(by_name["dots-tts"]["displayName"], "dots.tts")
        self.assertEqual(by_name["dots-tts"]["runtime"], "python")
        self.assertEqual(by_name["dots-tts"]["capabilities"], ["synthesize"])
        self.assertEqual(by_name["dots-tts"]["modelCount"], len(server.MODEL_CATALOG["dots-tts"]))
        self.assertFalse(by_name["dots-tts"]["external"])
        self.assertFalse(by_name["dots-tts"]["cuda"])

    def test_backend_runtime_facts_match_across_protocol_views(self) -> None:
        manager = server.ModelManager()

        with patch.object(model_manager, "model_package_available", return_value=True), patch.object(
            model_manager, "cuda_available", return_value=True
        ):
            listed = server.handle(manager, "list_backends", {})
            manifest = server.handle(manager, "backend_manifest", {})
            catalog = server.handle(manager, "model_catalog", {})

        listed_by_backend = {item["backend"]: item for item in listed}
        manifest_by_backend = {item["backend"]: item for item in manifest}
        catalog_by_backend = {}
        for item in catalog:
            catalog_by_backend.setdefault(item["backend"], item)

        self.assertEqual(set(listed_by_backend), set(manifest_by_backend))
        for backend, listed_item in listed_by_backend.items():
            with self.subTest(backend=backend):
                manifest_item = manifest_by_backend[backend]
                catalog_item = catalog_by_backend[backend]
                for key in ("package", "capabilities", "cuda"):
                    self.assertEqual(listed_item[key], manifest_item[key])
                    self.assertEqual(listed_item[key], catalog_item[key])
                self.assertEqual(listed_item["available"], manifest_item["available"])
                self.assertEqual(listed_item["available"], catalog_item["runtimeAvailable"])

    def test_external_adapter_module_registers_without_rust_changes(self) -> None:
        plugin_source = """
def load(model_path, use_gpu, gpu_device):
    return "python demo-adapter cpu", {"model_path": model_path}

def transcribe(model, request, label):
    return {
        "available": True,
        "transcribedText": "plugin result",
        "similarity": 1.0,
        "confidence": 1.0,
        "bestMatchStartOffset": 0,
        "bestMatchEndOffset": 0,
        "bestMatchSimilarity": 1.0,
        "bestMatchText": request.get("expectedText", ""),
        "backend": label,
    }

def register(registry):
    registry.register(
        backend="demo-adapter",
        package="demo_adapter_package",
        capabilities=("transcribe",),
        catalog=[{
            "value": "demo/model",
            "modelId": "demo/model",
            "label": "Demo adapter model",
            "group": "External adapters",
            "description": "Test adapter supplied outside the server module.",
            "recommended": False,
            "license": None,
        }],
        loader=load,
        transcribe=transcribe,
    )
"""
        with tempfile.TemporaryDirectory() as temporary_directory:
            plugin_dir = Path(temporary_directory)
            (plugin_dir / "demo_adapter.py").write_text(plugin_source, encoding="utf-8")
            with patch.dict(
                server.os.environ,
                {"SUBTITLES_TO_DUBBING_ADAPTER_DIRS": str(plugin_dir)},
                clear=False,
            ):
                manager = server.ModelManager()
                backends = server.handle(manager, "list_backends", {})
                manifest = server.handle(manager, "backend_manifest", {})
                catalog = server.handle(manager, "model_catalog", {})
                result = server.handle(
                    manager,
                    "transcribe",
                    {
                        "backend": "demo-adapter",
                        "modelPath": "demo/model",
                        "audioPath": "demo.wav",
                        "expectedText": "Expected",
                    },
                )

        self.assertIn("demo-adapter", {item["backend"] for item in backends})
        demo_manifest = next(item for item in manifest if item["backend"] == "demo-adapter")
        self.assertTrue(demo_manifest["external"])
        self.assertEqual(demo_manifest["capabilities"], ["transcribe"])
        self.assertEqual(demo_manifest["modelCount"], 1)
        self.assertIn("demo/model", {item["value"] for item in catalog if item["backend"] == "demo-adapter"})
        self.assertEqual(result["transcribedText"], "plugin result")
        self.assertEqual(result["backend"], "python demo-adapter cpu")

    def test_backend_jobs_report_completion_and_can_be_cancelled(self) -> None:
        manager = server.ModelManager()
        manager.synthesize = lambda request: {"audioBase64": "YQ==", "sampleRate": 24_000}  # type: ignore[method-assign]

        started = server.handle(manager, "start_job", {"operation": "synthesize", "request": {"text": "hello"}})
        self.assertRegex(started["jobId"], r"^[0-9a-f]{32}$")
        for _ in range(100):
            status = server.handle(manager, "job_status", {"jobId": started["jobId"]})
            if status["status"] == "completed":
                break
            time.sleep(0.01)
        self.assertEqual(status["status"], "completed")
        self.assertEqual(status["progress"], 1.0)
        self.assertEqual(status["result"]["sampleRate"], 24_000)

        entered = threading.Event()
        release = threading.Event()

        def slow_synthesis(request):
            entered.set()
            release.wait(1.0)
            return {"audioBase64": "Yg==", "sampleRate": 24_000}

        manager.synthesize = slow_synthesis  # type: ignore[method-assign]
        cancellable = server.handle(
            manager,
            "start_job",
            {"operation": "synthesize", "request": {"text": "slow"}},
        )
        self.assertTrue(entered.wait(1.0))
        self.assertTrue(server.handle(manager, "cancel_job", {"jobId": cancellable["jobId"]})["cancelled"])
        release.set()
        for _ in range(100):
            status = server.handle(manager, "job_status", {"jobId": cancellable["jobId"]})
            if status["status"] == "cancelled":
                break
            time.sleep(0.01)
        self.assertEqual(status["status"], "cancelled")
        self.assertIsNone(status["result"])

    def test_main_keeps_json_protocol_free_of_library_prints(self) -> None:
        protocol_output = io.StringIO()
        diagnostics_output = io.StringIO()
        protocol_input = io.StringIO('{"id": 1, "command": "status"}\n')

        class ReconfigurableStringIO(io.StringIO):
            def __init__(self, value: str = "") -> None:
                super().__init__(value)
                self.reconfigure_calls: list[dict[str, str]] = []

            def reconfigure(self, **kwargs: str) -> None:
                self.reconfigure_calls.append(kwargs)

        protocol_input = ReconfigurableStringIO(protocol_input.getvalue())
        protocol_output = ReconfigurableStringIO()

        def noisy_handle(_manager: object, _command: str, _payload: dict[str, object]) -> dict[str, object]:
            print("third-party diagnostic")
            return {"ready": True, "transcript": "Cześć, jestem Grześ."}

        with (
            patch.object(server, "ModelManager", return_value=object()),
            patch.object(server, "handle", side_effect=noisy_handle),
            patch.object(server.sys, "stdin", protocol_input),
            patch.object(server.sys, "stdout", protocol_output),
            patch.object(server.sys, "stderr", diagnostics_output),
        ):
            server.main()

        self.assertEqual(
            protocol_input.reconfigure_calls,
            [{"encoding": "utf-8", "errors": "strict"}],
        )
        self.assertEqual(
            protocol_output.reconfigure_calls,
            [{"encoding": "utf-8", "errors": "strict"}],
        )

        self.assertEqual(
            json.loads(protocol_output.getvalue()),
            {
                "id": 1,
                "ok": True,
                "result": {"ready": True, "transcript": "Cześć, jestem Grześ."},
            },
        )
        self.assertNotIn("Cześć", protocol_output.getvalue())
        self.assertIn("third-party diagnostic", diagnostics_output.getvalue())

    def test_main_preserves_jsonl_request_ids_and_error_envelopes(self) -> None:
        protocol_input = io.StringIO(
            '{"id": 7, "command": "backend_manifest"}\n'
            '{"id": 8, "command": "unknown_command"}\n'
            '{"id": 9, "command": "shutdown"}\n'
        )
        protocol_output = io.StringIO()
        diagnostics_output = io.StringIO()

        def contract_handle(_manager: object, command: str, _payload: dict[str, object]) -> dict[str, object]:
            if command == "backend_manifest":
                return {
                    "backend": "demo-adapter",
                    "capabilities": ["transcribe"],
                }
            if command == "shutdown":
                return {"shutdown": True}
            raise RuntimeError(f"Unknown command: {command}")

        with (
            patch.object(server, "ModelManager", return_value=object()),
            patch.object(server, "handle", side_effect=contract_handle),
            patch.object(server.sys, "stdin", protocol_input),
            patch.object(server.sys, "stdout", protocol_output),
            patch.object(server.sys, "stderr", diagnostics_output),
        ):
            server.main()

        responses = [json.loads(line) for line in protocol_output.getvalue().splitlines()]
        self.assertEqual([response["id"] for response in responses], [7, 8, 9])
        self.assertEqual(responses[0], {
            "id": 7,
            "ok": True,
            "result": {"backend": "demo-adapter", "capabilities": ["transcribe"]},
        })
        self.assertEqual(responses[1], {
            "id": 8,
            "ok": False,
            "error": "Unknown command: unknown_command",
        })
        self.assertEqual(responses[2], {"id": 9, "ok": True, "result": {"shutdown": True}})

    def test_jsonl_protocol_works_through_the_real_backend_process(self) -> None:
        process = subprocess.Popen(
            [sys.executable, str(server.PROJECT_ROOT / "python_backend" / "server.py")],
            cwd=server.PROJECT_ROOT,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="strict",
            bufsize=1,
        )
        requests = [
            {"id": 101, "command": "list_backends", "payload": {}},
            {"id": 102, "command": "model_catalog", "payload": {}},
            {
                "id": 103,
                "command": "unknown_command",
                "payload": {"transcript": "Cześć, jestem Grześ."},
            },
            {"id": 104, "command": "status", "payload": {"backend": "whisper"}},
            {"id": 105, "command": "backend_manifest", "payload": {}},
            {"id": 106, "command": "shutdown", "payload": {}},
        ]

        try:
            protocol_input = "".join(json.dumps(request, ensure_ascii=False) + "\n" for request in requests)
            protocol_output, diagnostics_output = process.communicate(input=protocol_input, timeout=30)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
            raise

        self.assertEqual(process.returncode, 0, diagnostics_output)
        responses = [json.loads(line) for line in protocol_output.splitlines() if line.strip()]
        self.assertEqual([response["id"] for response in responses], [101, 102, 103, 104, 105, 106])
        self.assertTrue(responses[0]["ok"])
        self.assertIn("whisper", {item["backend"] for item in responses[0]["result"]})
        self.assertTrue(responses[1]["ok"])
        self.assertIsInstance(responses[1]["result"], list)
        self.assertEqual(
            responses[2],
            {"id": 103, "ok": False, "error": "Unknown command: unknown_command"},
        )
        self.assertTrue(responses[3]["ok"])
        self.assertEqual(responses[3]["result"]["protocolVersion"], server.PROTOCOL_VERSION)
        self.assertTrue(responses[4]["ok"])
        self.assertIn("whisper", {item["backend"] for item in responses[4]["result"]})
        self.assertTrue(responses[5]["ok"])
        self.assertEqual(responses[5]["result"]["shutdown"], True)
        self.assertEqual(responses[5]["result"]["protocolVersion"], server.PROTOCOL_VERSION)

    def test_cancel_jobs_cancels_only_active_jobs_and_clears_stale_results(self) -> None:
        manager = server.ModelManager()
        active = server.BackendJob(
            job_id="active",
            operation="synthesize",
            error="stale error",
            result={"stale": True},
        )
        completed = server.BackendJob(
            job_id="completed",
            operation="synthesize",
            status="completed",
            error="completed error",
            result={"ok": True},
        )
        failed = server.BackendJob(
            job_id="failed",
            operation="synthesize",
            status="failed",
            error="failed error",
            result={"failed": True},
        )
        cancelled = server.BackendJob(
            job_id="cancelled",
            operation="synthesize",
            status="cancelled",
        )
        manager.jobs = {
            job.job_id: job
            for job in (active, completed, failed, cancelled)
        }

        self.assertEqual(manager.cancel_jobs(), 1)
        self.assertEqual(active.status, "cancelled")
        self.assertTrue(active.cancel_event.is_set())
        self.assertIsNone(active.error)
        self.assertIsNone(active.result)
        self.assertEqual(completed.status, "completed")
        self.assertEqual(completed.result, {"ok": True})
        self.assertEqual(failed.status, "failed")
        self.assertEqual(cancelled.status, "cancelled")
        self.assertFalse(manager.cancel_job("completed"))
        self.assertFalse(manager.cancel_job("missing"))

    def test_runtime_status_reports_process_and_adapter_diagnostics(self) -> None:
        manager = server.ModelManager()

        result = server.handle(manager, "runtime_status", {})

        self.assertTrue(result["running"])
        self.assertEqual(result["pid"], server.os.getpid())
        self.assertEqual(result["loadedModels"], 0)
        self.assertEqual(result["protocolVersion"], server.PROTOCOL_VERSION)
        self.assertEqual({item["backend"] for item in result["adapters"]}, set(server.BACKEND_SPECS))
        self.assertEqual(result["loadedModelDetails"], [])
        self.assertIn("cudaMemory", result)
        self.assertIn("available", result["cudaMemory"])

    def test_payload_value_accepts_rust_camel_case(self) -> None:
        self.assertEqual(server.payload_value({"modelPath": "models/demo"}, "model_path"), "models/demo")
        self.assertEqual(server.payload_value({"use_gpu": True}, "use_gpu"), True)
        self.assertEqual(server.payload_value({}, "missing", "fallback"), "fallback")

    def test_audio_path_validation_preserves_missing_file_messages(self) -> None:
        manager = server.ModelManager()
        manager._find = Mock(return_value=("python test cpu", object()))  # type: ignore[method-assign]

        for operation, message in (
            ("transcribe", "Audio file does not exist"),
            ("align", "Audio file does not exist"),
        ):
            with self.subTest(operation=operation):
                with self.assertRaisesRegex(RuntimeError, message):
                    getattr(manager, operation)(
                        {"modelPath": "model", "audioPath": "missing-audio.wav"}
                    )

        with self.assertRaisesRegex(RuntimeError, "Fish Speech reference audio does not exist"):
            server._fish_synthesis_inputs(
                {
                    "text": "Hello",
                    "promptAudioPath": "missing-reference.wav",
                    "promptText": "Reference",
                }
            )

        with self.assertRaisesRegex(RuntimeError, "VoxCPM reference audio does not exist"):
            server.voxcpm_synthesize(
                object(),
                {
                    "text": "Hello",
                    "referenceAudioPath": "missing-reference.wav",
                },
                "python VoxCPM local cpu",
            )

    def test_resolves_project_relative_paths_and_preserves_repo_ids(self) -> None:
        relative_path = str(Path("python_backend") / "server.py")
        expected_path = (server.PROJECT_ROOT / "python_backend" / "server.py").resolve()

        self.assertEqual(Path(server.resolve_model_reference(relative_path)), expected_path)
        self.assertEqual(Path(server.canonical_model_reference("whisper", relative_path)), expected_path)
        self.assertEqual(server.resolve_model_reference("Qwen/Qwen3-ASR-0.6B"), "Qwen/Qwen3-ASR-0.6B")
        self.assertEqual(
            server.canonical_model_reference("whisper", "Qwen/Qwen3-ASR-0.6B"),
            "Qwen/Qwen3-ASR-0.6B",
        )
        self.assertEqual(server.resolve_model_reference("  "), "")
        self.assertEqual(server.canonical_model_reference("whisper", "  "), "")

    def test_dots_runtime_bridge_allows_the_cuda_13_torch_audio_pair(self) -> None:
        fake_package = types.ModuleType("dots_tts")
        fake_package.__path__ = []  # type: ignore[attr-defined]
        fake_runtime = types.ModuleType("dots_tts.runtime")
        fake_runtime.DotsTtsRuntime = object()  # type: ignore[attr-defined]

        versions = {
            "torch": "2.13.0+cu130",
            "torchaudio": "2.11.0+cu130",
        }
        with patch(
            "importlib.metadata.version",
            side_effect=lambda distribution: versions[distribution],
        ), patch.dict(
            sys.modules,
            {"dots_tts": fake_package, "dots_tts.runtime": fake_runtime},
        ):
            runtime = server.import_dots_tts_runtime()

        self.assertIs(runtime, fake_runtime.DotsTtsRuntime)
