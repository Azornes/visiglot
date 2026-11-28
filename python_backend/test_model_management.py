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


class ModelManagementTests(unittest.TestCase):
    def test_builtin_adapters_register_model_loaders(self) -> None:
        manager = server.ModelManager()

        expected_loaders = {
            "qwen3-asr": "_load_qwen_asr",
            "qwen3-forced-aligner": "_load_forced_aligner",
            "whisper": "_load_whisper",
            "crisperwhisper": "_load_crisperwhisper",
            "dots-tts": "_load_dots_tts",
            "fish-speech": "_load_fish_speech",
            "voxcpm": "_load_voxcpm",
        }

        for backend, loader_name in expected_loaders.items():
            adapter = manager.registry.get(backend)
            self.assertIsNotNone(adapter)
            self.assertIsNotNone(adapter.loader)
            self.assertEqual(adapter.loader.__self__, manager)  # type: ignore[union-attr]
            self.assertEqual(adapter.loader.__func__, getattr(type(manager), loader_name))  # type: ignore[union-attr]

    def test_model_download_jobs_report_progress_and_cancel_active_work(self) -> None:
        manager = server.ModelManager()
        entered = threading.Event()

        def slow_download(
            backend: str,
            model_path: str,
            progress_callback=None,
            cancel_event=None,
        ):
            self.assertEqual((backend, model_path), ("whisper", "base"))
            progress_callback(
                {
                    "backend": backend,
                    "configuredReference": model_path,
                    "repoId": "Systran/faster-whisper-base",
                    "status": "downloading",
                    "downloadedBytes": 25,
                    "totalBytes": 100,
                    "progress": 0.25,
                }
            )
            entered.set()
            while not cancel_event.is_set():
                time.sleep(0.01)
            raise server.ModelDownloadCancelled("cancelled by test")

        manager.download_model = slow_download  # type: ignore[method-assign]
        started = server.handle(
            manager,
            "start_job",
            {
                "operation": "download_model",
                "request": {"backend": "whisper", "modelPath": "base"},
            },
        )
        self.assertTrue(entered.wait(1.0))

        status = server.handle(manager, "job_status", {"jobId": started["jobId"]})
        self.assertEqual(status["status"], "running")
        self.assertEqual(status["progress"], 0.25)
        self.assertEqual(status["progressPayload"]["downloadedBytes"], 25)

        self.assertTrue(server.handle(manager, "cancel_job", {"jobId": started["jobId"]})["cancelled"])
        status = server.handle(manager, "job_status", {"jobId": started["jobId"]})
        self.assertEqual(status["status"], "cancelling")
        for _ in range(100):
            status = server.handle(manager, "job_status", {"jobId": started["jobId"]})
            if status["status"] == "cancelled":
                break
            time.sleep(0.01)
        self.assertEqual(status["status"], "cancelled")
        self.assertIsNone(status["result"])

    def test_model_aliases_resolve_to_supported_huggingface_repositories(self) -> None:
        self.assertEqual(
            server.canonical_model_reference("whisper", "large"),
            "Systran/faster-whisper-large-v3",
        )
        self.assertEqual(
            server.canonical_model_reference("whisper", "turbo"),
            "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
        )
        self.assertEqual(
            server.canonical_model_reference("whisper", "distil-large-v3.5"),
            "distil-whisper/distil-large-v3.5-ct2",
        )

    def test_model_management_operations_validate_backend_and_reference(self) -> None:
        manager = server.ModelManager()
        operations = (
            ("download_model", "Model download requires a model reference"),
            ("delete_model", "Model removal requires a model reference"),
        )

        for operation, missing_reference_message in operations:
            with self.subTest(operation=operation, validation="backend"):
                with self.assertRaisesRegex(RuntimeError, "Unsupported model backend: missing-backend"):
                    getattr(manager, operation)("missing-backend", "model")

            with self.subTest(operation=operation, validation="reference"):
                with self.assertRaisesRegex(RuntimeError, missing_reference_message):
                    getattr(manager, operation)("whisper", "")

    def test_model_inventory_reports_local_model_metadata(self) -> None:
        manager = server.ModelManager()

        with tempfile.TemporaryDirectory() as temporary_directory:
            local_model = Path(temporary_directory) / "model.bin"
            local_model.write_bytes(b"local model")

            with patch.object(model_manager, "model_package_available", return_value=True), patch.object(
                model_manager, "cuda_available", return_value=False
            ):
                result = server.handle(
                    manager,
                    "model_inventory",
                    {
                        "models": [
                            {
                                "backend": "whisper",
                                "displayName": "Local Whisper",
                                "modelPath": str(local_model),
                            }
                        ]
                    },
                )

        self.assertEqual(len(result), 1)
        item = result[0]
        self.assertEqual(item["resolvedReference"], str(local_model.resolve()))
        self.assertTrue(item["downloaded"])
        self.assertEqual(item["location"], str(local_model.resolve()))
        self.assertEqual(item["sizeBytes"], len(b"local model"))
        self.assertFalse(item["canDownload"])
        self.assertFalse(item["canDelete"])
        self.assertEqual(item["status"], "downloaded")

    def test_model_catalog_contains_choices_for_every_registered_backend(self) -> None:
        manager = server.ModelManager()
        with patch.object(model_manager, "model_package_available", return_value=True), patch.object(
            model_manager, "cuda_available", return_value=True
        ):
            result = server.handle(manager, "model_catalog", {})

        by_backend = {}
        for item in result:
            by_backend.setdefault(item["backend"], []).append(item)

        self.assertEqual(set(by_backend), set(server.BACKEND_SPECS))
        self.assertIn("base", {item["value"] for item in by_backend["whisper"]})
        self.assertIn("Qwen/Qwen3-ASR-1.7B", {item["value"] for item in by_backend["qwen3-asr"]})
        self.assertIn("Qwen/Qwen3-ForcedAligner-0.6B", {item["value"] for item in by_backend["qwen3-forced-aligner"]})
        self.assertIn("large", {item["value"] for item in by_backend["crisperwhisper"]})
        self.assertIn("dots-studio/dots.tts-mf", {item["value"] for item in by_backend["dots-tts"]})
        self.assertIn("fishaudio/s2-pro", {item["value"] for item in by_backend["fish-speech"]})
        self.assertTrue(next(item for item in by_backend["whisper"] if item["value"] == "base")["recommended"])
        self.assertTrue(all(item["runtimeAvailable"] and item["cuda"] for item in result))

    def test_model_catalog_includes_approximate_size_and_hardware_requirements(self) -> None:
        manager = server.ModelManager()
        with patch.object(model_manager, "model_package_available", return_value=True), patch.object(
            model_manager, "cuda_available", return_value=True
        ):
            result = server.handle(manager, "model_catalog", {})

        whisper_base = next(item for item in result if item["backend"] == "whisper" and item["value"] == "base")
        dots_mf = next(item for item in result if item["backend"] == "dots-tts" and item["value"].endswith("dots.tts-mf"))
        self.assertGreater(whisper_base["estimatedSizeBytes"], 0)
        self.assertGreater(whisper_base["estimatedVramGb"], 0)
        self.assertFalse(whisper_base["cudaRecommended"])
        self.assertGreater(dots_mf["estimatedSizeBytes"], whisper_base["estimatedSizeBytes"])
        self.assertTrue(dots_mf["cudaRecommended"])

    def test_model_requirements_preserve_catalog_family_contract(self) -> None:
        expected = {
            ("whisper", "tiny"): {
                "estimatedSizeBytes": 75 * 1024**2,
                "estimatedVramGb": 1.0,
                "cudaRecommended": False,
            },
            ("whisper", "large-v3-turbo"): {
                "estimatedSizeBytes": 1_700 * 1024**2,
                "estimatedVramGb": 6.0,
                "cudaRecommended": True,
            },
            ("whisper", "distil-large-v3.5"): {
                "estimatedSizeBytes": 3_100 * 1024**2,
                "estimatedVramGb": 10.0,
                "cudaRecommended": True,
            },
            ("qwen3-asr", "models\\Qwen3-ASR-1.7B"): {
                "estimatedSizeBytes": 6_500 * 1024**2,
                "estimatedVramGb": 12.0,
                "cudaRecommended": True,
            },
            ("qwen3-forced-aligner", "Qwen/Qwen3-ForcedAligner-0.6B"): {
                "estimatedSizeBytes": 2_500 * 1024**2,
                "estimatedVramGb": 6.0,
                "cudaRecommended": True,
            },
            ("crisperwhisper", "large_pro"): {
                "estimatedSizeBytes": 4_500 * 1024**2,
                "estimatedVramGb": 10.0,
                "cudaRecommended": True,
            },
            ("dots-tts", "dots-studio/dots.tts-soar"): {
                "estimatedSizeBytes": 5 * 1024**3,
                "estimatedVramGb": 10.0,
                "cudaRecommended": True,
            },
            ("whisper", "custom-model"): {
                "estimatedSizeBytes": None,
                "estimatedVramGb": None,
                "cudaRecommended": False,
            },
        }

        for (backend, reference), requirements in expected.items():
            with self.subTest(backend=backend, reference=reference):
                self.assertEqual(server.model_requirements(backend, reference), requirements)

        fish_requirements = server.model_requirements("fish-speech", "fishaudio/s2-pro")
        self.assertIsNone(fish_requirements["estimatedSizeBytes"])
        self.assertEqual(fish_requirements["estimatedVramGb"], 24.0)
        self.assertTrue(fish_requirements["cudaRecommended"])

    def test_model_catalog_and_inventory_share_static_model_metadata(self) -> None:
        manager = server.ModelManager()
        model_reference = "Qwen/Qwen3-ASR-1.7B"

        with tempfile.TemporaryDirectory() as temporary_directory:
            with patch.object(model_manager, "model_package_available", return_value=True), patch.object(
                model_manager, "cuda_available", return_value=True
            ), patch.object(model_cache, "huggingface_cache_root", return_value=Path(temporary_directory)):
                catalog = server.handle(manager, "model_catalog", {})
                inventory = server.handle(
                    manager,
                    "model_inventory",
                    {
                        "models": [
                            {
                                "backend": "qwen3-asr",
                                "displayName": "Qwen3-ASR",
                                "modelPath": model_reference,
                            }
                        ]
                    },
                )

        catalog_item = next(
            item
            for item in catalog
            if item["backend"] == "qwen3-asr" and item["value"] == model_reference
        )
        inventory_item = inventory[0]
        for key in (
            "package",
            "capabilities",
            "runtimeAvailable",
            "cuda",
            "estimatedSizeBytes",
            "estimatedVramGb",
            "cudaRecommended",
        ):
            with self.subTest(key=key):
                self.assertEqual(inventory_item[key], catalog_item[key])

    def test_model_download_rejects_insufficient_disk_space_before_network_call(self) -> None:
        manager = server.ModelManager()
        with tempfile.TemporaryDirectory() as temporary_directory:
            cache_root = Path(temporary_directory)
            download = Mock()
            with patch.object(model_cache, "huggingface_cache_root", return_value=cache_root), patch.object(
                model_manager, "available_disk_bytes", return_value=1024**3
            ), patch.object(model_manager, "download_huggingface_snapshot", download):
                with self.assertRaisesRegex(RuntimeError, "Not enough free disk space"):
                    server.handle(
                        manager,
                        "download_model",
                        {"backend": "qwen3-asr", "modelPath": "Qwen/Qwen3-ASR-1.7B"},
                    )

        download.assert_not_called()

    def test_model_inventory_reports_insufficient_disk_space(self) -> None:
        manager = server.ModelManager()
        free_disk = 1024**3

        with tempfile.TemporaryDirectory() as temporary_directory:
            with patch.object(
                model_cache, "huggingface_cache_root", return_value=Path(temporary_directory)
            ), patch.object(model_manager, "model_package_available", return_value=True), patch.object(
                model_manager, "cuda_available", return_value=False
            ), patch.object(model_manager, "available_disk_bytes", return_value=free_disk):
                result = server.handle(
                    manager,
                    "model_inventory",
                    {
                        "models": [
                            {
                                "backend": "qwen3-asr",
                                "displayName": "Qwen3-ASR",
                                "modelPath": "Qwen/Qwen3-ASR-1.7B",
                            }
                        ]
                    },
                )

        item = result[0]
        self.assertEqual(item["status"], "insufficient-disk")
        self.assertFalse(item["canDownload"])
        self.assertEqual(item["freeDiskBytes"], free_disk)
        self.assertEqual(
            item["downloadWarning"],
            "Approximately 6.3 GiB is required, but only 1.0 GiB is available",
        )
        self.assertEqual(item["message"], item["downloadWarning"])

    def test_model_inventory_allows_download_at_disk_space_threshold(self) -> None:
        manager = server.ModelManager()
        estimated_size = 6_500 * 1024**2
        free_disk = int(estimated_size * 1.1)

        with tempfile.TemporaryDirectory() as temporary_directory:
            with patch.object(
                model_cache, "huggingface_cache_root", return_value=Path(temporary_directory)
            ), patch.object(model_manager, "model_package_available", return_value=True), patch.object(
                model_manager, "cuda_available", return_value=False
            ), patch.object(model_manager, "available_disk_bytes", return_value=free_disk):
                result = server.handle(
                    manager,
                    "model_inventory",
                    {
                        "models": [
                            {
                                "backend": "qwen3-asr",
                                "displayName": "Qwen3-ASR",
                                "modelPath": "Qwen/Qwen3-ASR-1.7B",
                            }
                        ]
                    },
                )

        item = result[0]
        self.assertEqual(item["status"], "not-downloaded")
        self.assertTrue(item["canDownload"])
        self.assertIsNone(item["downloadWarning"])

    def test_model_download_space_check_ignores_unknown_requirements(self) -> None:
        for estimated_size, free_disk in ((None, 1024**3), (1024**3, None), (0, 0)):
            with self.subTest(estimated_size=estimated_size, free_disk=free_disk):
                result = server.model_download_space_check(estimated_size, free_disk)

                self.assertFalse(result.insufficient)
                self.assertIsNone(result.warning)

    def test_model_inventory_reports_alias_cache_and_loaded_state(self) -> None:
        manager = server.ModelManager()
        manager.models["crisperwhisper|large|False|0"] = ("python crisperwhisper cpu", object())

        with tempfile.TemporaryDirectory() as temporary_directory:
            cache_root = Path(temporary_directory)
            snapshot = (
                cache_root
                / "models--nyralabs--CrisperWhisper2.0_large"
                / "snapshots"
                / "revision"
            )
            snapshot.mkdir(parents=True)
            (snapshot / "config.json").write_text("{}", encoding="utf-8")

            with patch.object(model_cache, "huggingface_cache_root", return_value=cache_root), patch.object(
                model_manager, "model_package_available", return_value=True
            ), patch.object(model_manager, "cuda_available", return_value=False):
                result = server.handle(
                    manager,
                    "model_inventory",
                    {
                        "models": [
                            {
                                "backend": "crisperwhisper",
                                "displayName": "CrisperWhisper",
                                "modelPath": "large",
                            }
                        ]
                    },
                )

        self.assertEqual(len(result), 1)
        item = result[0]
        self.assertEqual(item["resolvedReference"], "nyralabs/CrisperWhisper2.0_large")
        self.assertTrue(item["downloaded"])
        self.assertTrue(item["loaded"])
        self.assertEqual(item["loadedCount"], 1)
        self.assertEqual(item["status"], "loaded")
        self.assertEqual(item["modelRevision"], "hf:nyralabs/CrisperWhisper2.0_large@revision")
        self.assertGreater(item["sizeBytes"], 0)
        self.assertFalse(item["canDownload"])
        self.assertFalse(item["canDelete"])

    def test_loaded_model_details_preserve_cache_key_fields(self) -> None:
        manager = server.ModelManager()
        key = "whisper|org/model|True|2"
        manager.models[key] = ("python whisper cuda", object())
        manager.model_last_used[key] = 12.5

        with patch.object(model_manager, "model_requirements", return_value={"estimatedVramGb": 4.0}):
            details = manager.loaded_model_details()

        self.assertEqual(
            details,
            [
                {
                    "backend": "whisper",
                    "modelPath": "org/model",
                    "label": "python whisper cuda",
                    "useGpu": True,
                    "gpuDevice": 2,
                    "estimatedVramGb": 4.0,
                    "lastUsed": 12.5,
                }
            ],
        )

    def test_loaded_model_key_round_trips_all_identity_fields(self) -> None:
        key = server.loaded_model_key("whisper", "org/model", True, 2)

        self.assertEqual(key, "whisper|org/model|True|2")
        self.assertEqual(
            server.parse_loaded_model_key(key),
            ("whisper", "org/model", True, 2),
        )

    def test_parse_loaded_model_key_rejects_invalid_device(self) -> None:
        self.assertIsNone(server.parse_loaded_model_key("whisper|org/model|True|gpu"))

    def test_loaded_model_details_ignore_malformed_cache_keys(self) -> None:
        manager = server.ModelManager()
        manager.models["malformed"] = ("invalid", object())

        self.assertEqual(manager.loaded_model_details(), [])

    def test_loaded_model_count_avoids_reference_prefix_collisions(self) -> None:
        manager = server.ModelManager()
        manager.models = {
            "whisper|org/model|False|0": ("whisper", object()),
            "whisper|org/model-extra|False|0": ("whisper", object()),
            "dots-tts|org/model|False|0": ("dots", object()),
        }

        self.assertEqual(
            manager._loaded_model_count("whisper", "org/model", "org/model"),
            1,
        )

    def test_unload_removes_only_requested_backend(self) -> None:
        manager = server.ModelManager()
        manager.models = {
            "whisper|base|False|0": ("whisper", object()),
            "dots-tts|dots-studio/dots.tts-mf|False|0": ("dots", object()),
        }
        manager.model_last_used = {key: 1.0 for key in manager.models}

        manager.unload("whisper")

        self.assertNotIn("whisper|base|False|0", manager.models)
        self.assertNotIn("whisper|base|False|0", manager.model_last_used)
        self.assertIn("dots-tts|dots-studio/dots.tts-mf|False|0", manager.models)

    def test_huggingface_cache_entry_and_scan_share_common_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            cache_root = Path(temporary_directory)
            downloaded_repo = cache_root / "models--org--downloaded"
            downloaded_snapshot = downloaded_repo / "snapshots" / "revision"
            downloaded_snapshot.mkdir(parents=True)
            (downloaded_snapshot / "weights.bin").write_bytes(b"weights")
            (downloaded_repo / "refs").mkdir()
            (downloaded_repo / "refs" / "main").write_text("revision\n", encoding="utf-8")
            empty_repo = cache_root / "models--org--empty"
            empty_repo.mkdir()

            with patch.object(model_cache, "huggingface_cache_root", return_value=cache_root):
                direct = server.huggingface_cache_entry("org/downloaded")
                scanned = {
                    entry["repoId"]: entry for entry in server.huggingface_cache_entries()
                }

        self.assertIsNotNone(direct)
        self.assertEqual(direct["revision"], "revision")
        self.assertEqual(
            {key: direct[key] for key in ("downloaded", "location", "sizeBytes")},
            {
                key: scanned["org/downloaded"][key]
                for key in ("downloaded", "location", "sizeBytes")
            },
        )
        self.assertTrue(scanned["org/downloaded"]["downloaded"])
        self.assertFalse(scanned["org/empty"]["downloaded"])

    def test_model_download_resolves_alias_and_reuses_huggingface_cache(self) -> None:
        manager = server.ModelManager()

        with tempfile.TemporaryDirectory() as temporary_directory:
            cache_root = Path(temporary_directory)
            downloaded_snapshot = (
                cache_root
                / "models--Systran--faster-whisper-base"
                / "snapshots"
                / "revision"
            )

            def fake_download(repo_id: str) -> Path:
                self.assertEqual(repo_id, "Systran/faster-whisper-base")
                downloaded_snapshot.mkdir(parents=True)
                (downloaded_snapshot / "config.json").write_text("{}", encoding="utf-8")
                return downloaded_snapshot

            download = Mock(side_effect=fake_download)
            with patch.object(model_cache, "huggingface_cache_root", return_value=cache_root), patch.object(
                model_manager, "download_huggingface_snapshot", download
            ):
                result = server.handle(
                    manager,
                    "download_model",
                    {"backend": "whisper", "modelPath": "base"},
                )
                cached_result = server.handle(
                    manager,
                    "download_model",
                    {"backend": "whisper", "modelPath": "base"},
                )

        self.assertEqual(result["resolvedReference"], "Systran/faster-whisper-base")
        self.assertTrue(result["downloaded"])
        self.assertFalse(result["alreadyPresent"])
        self.assertEqual(set(result), MODEL_OPERATION_RESULT_KEYS)
        self.assertEqual(set(cached_result), MODEL_OPERATION_RESULT_KEYS)
        self.assertTrue(cached_result["alreadyPresent"])
        download.assert_called_once_with("Systran/faster-whisper-base")

    def test_model_download_forwards_byte_progress_with_model_identity(self) -> None:
        manager = server.ModelManager()
        progress_events: list[dict[str, object]] = []

        with tempfile.TemporaryDirectory() as temporary_directory:
            cache_root = Path(temporary_directory)
            downloaded_snapshot = (
                cache_root
                / "models--Systran--faster-whisper-base"
                / "snapshots"
                / "revision"
            )

            def fake_download(repo_id: str, progress_callback=None) -> Path:
                self.assertEqual(repo_id, "Systran/faster-whisper-base")
                self.assertIsNotNone(progress_callback)
                progress_callback(
                    {
                        "repoId": repo_id,
                        "status": "downloading",
                        "downloadedBytes": 25,
                        "totalBytes": 100,
                        "progress": 0.25,
                        "speedBytesPerSecond": 25,
                        "etaSeconds": 3,
                    }
                )
                downloaded_snapshot.mkdir(parents=True)
                (downloaded_snapshot / "config.json").write_text("{}", encoding="utf-8")
                return downloaded_snapshot

            with patch.object(model_cache, "huggingface_cache_root", return_value=cache_root), patch.object(
                model_manager, "download_huggingface_snapshot", fake_download
            ):
                result = manager.download_model(
                    "whisper",
                    "base",
                    progress_callback=progress_events.append,
                )

        self.assertTrue(result["downloaded"])
        self.assertEqual(len(progress_events), 1)
        self.assertEqual(progress_events[0]["backend"], "whisper")
        self.assertEqual(progress_events[0]["configuredReference"], "base")
        self.assertEqual(progress_events[0]["downloadedBytes"], 25)
        self.assertEqual(progress_events[0]["totalBytes"], 100)
        self.assertEqual(progress_events[0]["progress"], 0.25)

    def test_local_model_download_result_has_operation_schema(self) -> None:
        manager = server.ModelManager()

        with tempfile.TemporaryDirectory() as temporary_directory:
            local_model = Path(temporary_directory) / "local-model"
            local_model.mkdir()
            (local_model / "config.json").write_text("{}", encoding="utf-8")

            result = server.handle(
                manager,
                "download_model",
                {"backend": "whisper", "modelPath": str(local_model)},
            )

        self.assertEqual(set(result), MODEL_OPERATION_RESULT_KEYS)
        self.assertTrue(result["downloaded"])
        self.assertTrue(result["alreadyPresent"])
        self.assertFalse(result["deleted"])

    def test_model_delete_removes_only_cache_entry_and_requires_unload(self) -> None:
        manager = server.ModelManager()

        with tempfile.TemporaryDirectory() as temporary_directory:
            cache_root = Path(temporary_directory)
            cache_entry = cache_root / "models--Systran--faster-whisper-base"
            (cache_entry / "snapshots" / "revision").mkdir(parents=True)
            (cache_entry / "snapshots" / "revision" / "config.json").write_text("{}", encoding="utf-8")

            with patch.object(model_cache, "huggingface_cache_root", return_value=cache_root):
                manager.models["whisper|Systran/faster-whisper-base|False|0"] = ("whisper", object())
                with self.assertRaisesRegex(RuntimeError, "Unload the model"):
                    server.handle(
                        manager,
                        "delete_model",
                        {"backend": "whisper", "modelPath": "base"},
                    )

                manager.models.clear()
                result = server.handle(
                    manager,
                    "delete_model",
                    {"backend": "whisper", "modelPath": "base"},
                )
                self.assertFalse(cache_entry.exists())
                missing_result = server.handle(
                    manager,
                    "delete_model",
                    {"backend": "whisper", "modelPath": "base"},
                )

        self.assertTrue(result["deleted"])
        self.assertFalse(result["downloaded"])
        self.assertEqual(set(result), MODEL_OPERATION_RESULT_KEYS)
        self.assertFalse(missing_result["deleted"])
        self.assertEqual(set(missing_result), MODEL_OPERATION_RESULT_KEYS)

    def test_model_cache_prune_keeps_configured_and_loaded_entries(self) -> None:
        manager = server.ModelManager()

        with tempfile.TemporaryDirectory() as temporary_directory:
            cache_root = Path(temporary_directory)
            configured = cache_root / "models--org--configured" / "snapshots" / "revision"
            unused = cache_root / "models--org--unused" / "snapshots" / "revision"
            loaded = cache_root / "models--org--loaded" / "snapshots" / "revision"
            for snapshot in (configured, unused, loaded):
                snapshot.mkdir(parents=True)
                (snapshot / "config.json").write_text("{}", encoding="utf-8")
            manager.models["whisper|org/loaded|False|0"] = ("python whisper cpu", object())

            requests = [{"backend": "whisper", "modelPath": "org/configured"}]
            with patch.object(model_cache, "huggingface_cache_root", return_value=cache_root):
                summary = server.handle(manager, "model_cache_summary", {"models": requests})
                by_repo = {entry["repoId"]: entry for entry in summary["entries"]}
                self.assertTrue(by_repo["org/configured"]["protected"])
                self.assertTrue(by_repo["org/loaded"]["loaded"])
                self.assertTrue(by_repo["org/unused"]["canDelete"])
                self.assertGreater(summary["reclaimableBytes"], 0)

                pruned = server.handle(manager, "prune_model_cache", {"models": requests})

            self.assertEqual(pruned["deletedCount"], 1)
            self.assertGreater(pruned["deletedBytes"], 0)
            self.assertTrue(configured.parent.parent.exists())
            self.assertFalse(unused.parent.parent.exists())
            self.assertTrue(loaded.parent.parent.exists())

    def test_model_inventory_and_cache_protection_share_request_normalization(self) -> None:
        manager = server.ModelManager()

        with tempfile.TemporaryDirectory() as temporary_directory:
            cache_root = Path(temporary_directory)
            configured = cache_root / "models--org--configured" / "snapshots" / "revision"
            configured.mkdir(parents=True)
            (configured / "config.json").write_text("{}", encoding="utf-8")

            requests = [{"backend": "  whisper  ", "modelPath": "  org/configured  "}]
            with patch.object(model_cache, "huggingface_cache_root", return_value=cache_root), patch.object(
                model_manager, "model_package_available", return_value=True
            ), patch.object(model_manager, "cuda_available", return_value=False):
                inventory = server.handle(manager, "model_inventory", {"models": requests})
                summary = server.handle(manager, "model_cache_summary", {"models": requests})

        self.assertEqual(inventory[0]["backend"], "whisper")
        self.assertEqual(inventory[0]["configuredReference"], "org/configured")
        configured_entry = next(entry for entry in summary["entries"] if entry["repoId"] == "org/configured")
        self.assertTrue(configured_entry["protected"])
        self.assertFalse(configured_entry["canDelete"])

    def test_local_model_revision_changes_when_metadata_changes(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            model_path = Path(temporary_directory)
            config = model_path / "config.json"
            config.write_text('{"hidden_size": 128}', encoding="utf-8")
            first = server.model_revision("dots-tts", str(model_path), str(model_path))
            config.write_text('{"hidden_size": 256}', encoding="utf-8")
            second = server.model_revision("dots-tts", str(model_path), str(model_path))

        self.assertIsNotNone(first)
        self.assertIsNotNone(second)
        self.assertNotEqual(first, second)

    def test_gpu_scheduler_releases_least_recently_used_model_before_loading(self) -> None:
        manager = server.ModelManager()
        old_key = "whisper|base|True|0"
        manager.models[old_key] = ("python whisper cuda", object())
        manager.model_last_used[old_key] = 1.0
        with patch.object(model_manager, "cuda_available", return_value=True), patch.object(
            model_manager,
            "cuda_memory_status",
            side_effect=[
                {"freeBytes": 1024**3},
                {"freeBytes": 12 * 1024**3},
            ],
        ):
            manager._reclaim_gpu_memory("dots-tts", "dots-studio/dots.tts-mf", True, 0)

        self.assertNotIn(old_key, manager.models)
        self.assertNotIn(old_key, manager.model_last_used)

    def test_gpu_scheduler_rechecks_exclusive_model_when_it_is_already_loaded(self) -> None:
        manager = server.ModelManager()
        fish_key = "fish-speech|fishaudio/s2-pro|True|0"
        asr_key = "crisperwhisper|large|True|0"
        manager.models = {
            fish_key: ("python Fish Speech local cuda", object()),
            asr_key: ("python crisperwhisper cuda", object()),
        }
        manager.model_last_used = {fish_key: 1.0, asr_key: 2.0}

        with patch.object(model_manager, "cuda_available", return_value=True):
            manager.load("fish-speech", "fishaudio/s2-pro", True, 0)

        self.assertIn(fish_key, manager.models)
        self.assertNotIn(asr_key, manager.models)


if __name__ == "__main__":
    unittest.main()
