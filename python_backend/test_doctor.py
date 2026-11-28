import unittest
from unittest.mock import patch

import doctor


class DoctorTests(unittest.TestCase):
    def test_report_contains_runtime_and_dependency_checks(self) -> None:
        runtime = {
            "cudaMemory": {
                "available": True,
                "device": 0,
                "freeBytes": 8 * 1024**3,
                "totalBytes": 16 * 1024**3,
            },
            "adapters": [
                {"backend": "whisper", "available": True},
                {"backend": "dots-tts", "available": False},
            ],
            "loadedModels": 1,
        }

        def command_result(
            command: str,
            label: str,
            *,
            required: bool,
            version_args: tuple[str, ...] = ("--version",),
            fix: str | None = None,
        ):
            return {"ok": True, "required": required, "message": f"{label} 1.0"}

        def module_result(
            module_name: str,
            label: str,
            *,
            required: bool,
            distribution: str | None = None,
            fix: str | None = None,
        ):
            return {"ok": True, "required": required, "message": f"{label} 1.0"}

        with (
            patch.object(doctor.server, "ModelManager", return_value=object()),
            patch.object(doctor.server, "handle", return_value=runtime),
            patch.object(doctor, "command_check", side_effect=command_result),
            patch.object(doctor, "module_check", side_effect=module_result),
            patch.object(
                doctor,
                "runtime_import_check",
                return_value={"ok": True, "required": False, "message": "dots.tts runtime import succeeded"},
            ),
        ):
            report = doctor.build_report()

        self.assertEqual(report["requiredFailures"], [])
        self.assertTrue(report["checks"]["cuda"]["ok"])
        self.assertEqual(report["checks"]["cuda"]["freeBytes"], 8 * 1024**3)
        self.assertEqual(report["checks"]["adapters"]["message"], "1/2 model adapters available")
        self.assertIn("torch", report["checks"])
        self.assertIn("triton", report["checks"])
        self.assertIn("sageAttention", report["checks"])
        self.assertIn("dotsTtsRuntime", report["checks"])
        self.assertIn("hfXet", report["checks"])

    def test_main_returns_failure_when_required_check_is_missing(self) -> None:
        with patch.object(doctor, "build_report", return_value={"requiredFailures": ["ffmpeg"]}):
            self.assertEqual(doctor.main(), 1)


if __name__ == "__main__":
    unittest.main()
