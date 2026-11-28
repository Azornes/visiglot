from pathlib import Path
import unittest


PROJECT_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = PROJECT_ROOT / "scripts"


class PythonSetupScriptTests(unittest.TestCase):
    INSTALL_SCRIPTS = (
        "setup-python-backend.bat",
        "setup-python-backend-cuda.bat",
        "setup-python-backend-dots.bat",
        "setup-python-backend-crisperwhisper.bat",
        "setup-python-backend-fish.bat",
        "setup-python-backend-voxcpm.bat",
    )

    def test_shared_helper_prepares_the_uv_environment(self):
        content = (SCRIPTS_DIR / "ensure-python-venv.bat").read_text(encoding="utf-8")
        self.assertIn('cd /d "%~dp0.."', content)
        self.assertIn("where uv >nul 2>nul", content)
        self.assertIn("if not exist .venv\\Scripts\\python.exe", content)
        self.assertIn("call uv venv --python 3.12 .venv", content)
        self.assertIn("if errorlevel 1 exit /b 1", content)

    def test_backend_install_scripts_call_the_shared_uv_environment_helper(self):
        for script_name in self.INSTALL_SCRIPTS:
            with self.subTest(script=script_name):
                content = (SCRIPTS_DIR / script_name).read_text(encoding="utf-8")
                self.assertIn('call "%~dp0ensure-python-venv.bat"', content)
                self.assertIn("if errorlevel 1 exit /b 1", content)
                self.assertNotIn("where uv >nul 2>nul", content)
                self.assertNotIn("call uv venv --python 3.12 .venv", content)

    def test_full_setup_dispatches_to_backend_specific_installers(self):
        content = (SCRIPTS_DIR / "setup-python-backend-full.bat").read_text(encoding="utf-8")
        self.assertIn('cd /d "%~dp0.."', content)
        self.assertIn("where uv >nul 2>nul", content)
        self.assertIn('call "%~dp0setup-python-backend.bat"', content)
        self.assertIn('call "%~dp0setup-python-backend-cuda.bat"', content)
        self.assertIn('call "%~dp0setup-python-backend-dots.bat"', content)
        self.assertIn('call "%~dp0setup-python-backend-crisperwhisper.bat"', content)
        self.assertIn('call "%~dp0setup-python-backend-voxcpm.bat"', content)

    def test_fish_setup_restores_the_project_cuda_stack(self):
        content = (SCRIPTS_DIR / "setup-python-backend-fish.bat").read_text(encoding="utf-8")

        self.assertIn("fish-speech[%FISH_EXTRA%]", content)
        self.assertIn("where nvidia-smi >nul 2>nul", content)
        self.assertIn('call "%~dp0setup-python-backend-cuda.bat"', content)

    def test_cuda_setup_uses_the_torch_213_acceleration_stack(self):
        requirements = (PROJECT_ROOT / "python_backend" / "requirements-qwen-cuda.txt").read_text(encoding="utf-8")
        cuda_setup = (SCRIPTS_DIR / "setup-python-backend-cuda.bat").read_text(encoding="utf-8")

        self.assertIn("download.pytorch.org/whl/cu130", requirements)
        self.assertIn("torch==2.13.0+cu130", requirements)
        self.assertIn("torchvision==0.28.0+cu130", requirements)
        self.assertIn("torchaudio==2.11.0+cu130", cuda_setup)
        self.assertIn('"triton-windows<3.8"', cuda_setup)
        self.assertIn("SageAttention/releases/download/v2.2.0-windows.post6", cuda_setup)
        self.assertIn("2.13.0", cuda_setup)
        self.assertIn("13.0", cuda_setup)


if __name__ == "__main__":
    unittest.main()
