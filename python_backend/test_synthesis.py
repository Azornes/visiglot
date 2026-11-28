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
from model_backend import model_cache, model_manager, protocol_helpers

BACKEND_PROTOCOL_CONTRACT = json.loads(
    (Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "backend-protocol-contract.json").read_text(
        encoding="utf-8"
    )
)
MODEL_OPERATION_RESULT_KEYS = set(BACKEND_PROTOCOL_CONTRACT["operationResult"])


class BackendSynthesisTests(unittest.TestCase):
    def test_qwen_loaders_forward_shared_device_and_dtype_contract(self) -> None:
        calls: dict[str, tuple[tuple[object, ...], dict[str, object]]] = {}

        class FakeAsrModel:
            @classmethod
            def from_pretrained(cls, *args: object, **kwargs: object) -> dict[str, object]:
                calls["asr"] = (args, kwargs)
                return {"kind": "asr"}

        class FakeForcedAligner:
            @classmethod
            def from_pretrained(cls, *args: object, **kwargs: object) -> dict[str, object]:
                calls["aligner"] = (args, kwargs)
                return {"kind": "aligner"}

        fake_torch = types.ModuleType("torch")
        fake_torch.bfloat16 = object()
        fake_torch.float32 = object()
        fake_qwen = types.ModuleType("qwen_asr")
        fake_qwen.Qwen3ASRModel = FakeAsrModel
        fake_qwen.Qwen3ForcedAligner = FakeForcedAligner
        manager = server.ModelManager()

        with patch.object(model_manager, "cuda_available", return_value=True), patch.dict(
            sys.modules,
            {"torch": fake_torch, "qwen_asr": fake_qwen},
        ):
            self.assertEqual(manager._load_qwen_asr("asr-model", True, 2), {"kind": "asr"})
            self.assertEqual(manager._load_forced_aligner("aligner-model", True, 3), {"kind": "aligner"})

        self.assertEqual(calls["asr"][0], ("asr-model",))
        self.assertIs(calls["asr"][1]["dtype"], fake_torch.bfloat16)
        self.assertEqual(calls["asr"][1]["device_map"], "cuda:2")
        self.assertEqual(calls["asr"][1]["max_inference_batch_size"], 1)
        self.assertEqual(calls["asr"][1]["max_new_tokens"], 256)

        self.assertEqual(calls["aligner"][0], ("aligner-model",))
        self.assertIs(calls["aligner"][1]["dtype"], fake_torch.bfloat16)
        self.assertEqual(calls["aligner"][1]["device_map"], "cuda:3")
        self.assertNotIn("max_inference_batch_size", calls["aligner"][1])
        self.assertNotIn("max_new_tokens", calls["aligner"][1])

        with patch.object(model_manager, "cuda_available", return_value=False), patch.dict(
            sys.modules,
            {"torch": fake_torch, "qwen_asr": fake_qwen},
        ):
            manager._load_forced_aligner("aligner-cpu", True, 7)

        self.assertIs(calls["aligner"][1]["dtype"], fake_torch.float32)
        self.assertEqual(calls["aligner"][1]["device_map"], "cpu")

    def test_fish_speech_loader_builds_the_local_llama_and_decoder_runtime(self) -> None:
        calls: dict[str, object] = {}

        class FakeEngine:
            def __init__(self, **kwargs: object) -> None:
                calls["engine"] = kwargs

        def fake_launch(**kwargs: object) -> object:
            calls["llama"] = kwargs
            return object()

        def fake_decoder(**kwargs: object) -> object:
            calls["decoder"] = kwargs
            return object()

        fake_torch = types.ModuleType("torch")
        fake_torch.bfloat16 = object()  # type: ignore[attr-defined]
        fake_fish = types.ModuleType("fish_speech")
        fake_fish.__path__ = []  # type: ignore[attr-defined]
        fake_engine_module = types.ModuleType("fish_speech.inference_engine")
        fake_engine_module.TTSInferenceEngine = FakeEngine  # type: ignore[attr-defined]
        fake_dac_module = types.ModuleType("fish_speech.models.dac.inference")
        fake_dac_module.load_model = fake_decoder  # type: ignore[attr-defined]
        fake_text_module = types.ModuleType("fish_speech.models.text2semantic.inference")
        fake_text_module.launch_thread_safe_queue = fake_launch  # type: ignore[attr-defined]
        fake_models = types.ModuleType("fish_speech.models")
        fake_models.__path__ = []  # type: ignore[attr-defined]
        fake_dac = types.ModuleType("fish_speech.models.dac")
        fake_dac.__path__ = []  # type: ignore[attr-defined]
        fake_text2semantic = types.ModuleType("fish_speech.models.text2semantic")
        fake_text2semantic.__path__ = []  # type: ignore[attr-defined]

        manager = server.ModelManager()
        with tempfile.TemporaryDirectory() as temporary_directory:
            checkpoint = Path(temporary_directory)
            (checkpoint / "codec.pth").write_bytes(b"codec")
            with patch.object(model_manager, "cuda_available", return_value=False), patch.dict(
                "sys.modules",
                {
                    "torch": fake_torch,
                    "fish_speech": fake_fish,
                    "fish_speech.models": fake_models,
                    "fish_speech.models.dac": fake_dac,
                    "fish_speech.models.text2semantic": fake_text2semantic,
                    "fish_speech.inference_engine": fake_engine_module,
                    "fish_speech.models.dac.inference": fake_dac_module,
                    "fish_speech.models.text2semantic.inference": fake_text_module,
                },
            ):
                runtime = manager._load_fish_speech(str(checkpoint), True, 0)

        self.assertIsInstance(runtime, server.FishSpeechRuntime)
        self.assertEqual(calls["llama"]["checkpoint_path"], checkpoint)
        self.assertEqual(calls["llama"]["device"], "cpu")
        self.assertIs(calls["llama"]["precision"], fake_torch.bfloat16)
        self.assertEqual(calls["decoder"]["config_name"], "modded_dac_vq")
        self.assertEqual(calls["decoder"]["checkpoint_path"], checkpoint / "codec.pth")
        self.assertIs(calls["engine"]["llama_queue"], runtime.llama_queue)

    def test_voxcpm_loader_selects_cuda_and_enables_compile_optimization(self) -> None:
        calls: dict[str, object] = {}

        class FakeVoxCPM:
            @classmethod
            def from_pretrained(cls, *args: object, **kwargs: object) -> object:
                calls["args"] = args
                calls["kwargs"] = kwargs
                return {"kind": "voxcpm"}

        fake_voxcpm = types.ModuleType("voxcpm")
        fake_voxcpm.VoxCPM = FakeVoxCPM  # type: ignore[attr-defined]
        manager = server.ModelManager()

        with patch.object(model_manager, "cuda_available", return_value=True), patch.object(
            model_manager, "select_cuda_device"
        ) as select_device, patch.dict(sys.modules, {"voxcpm": fake_voxcpm}), patch.object(
            model_manager, "find_cached_snapshot", return_value=None
        ):
            result = manager._load_voxcpm("openbmb/VoxCPM2", True, 2)

        self.assertEqual(result, {"kind": "voxcpm"})
        self.assertEqual(calls["args"], ("openbmb/VoxCPM2",))
        select_device.assert_called_once_with(2)
        self.assertEqual(
            calls["kwargs"],
            {"load_denoiser": False, "optimize": False, "device": "cuda"},
        )

        with patch.object(model_manager, "cuda_available", return_value=True), patch.object(
            model_manager, "select_cuda_device"
        ), patch.dict(sys.modules, {"voxcpm": fake_voxcpm}), patch.object(
            model_manager, "find_cached_snapshot", return_value=Path("/cached/snapshot")
        ):
            cached_result = manager._load_voxcpm("openbmb/VoxCPM2", True, 2)

        self.assertEqual(cached_result, {"kind": "voxcpm"})
        self.assertEqual(calls["args"], (str(Path("/cached/snapshot")),))

    def test_synthesize_serializes_voxcpm_audio_and_forwards_cloning_controls(self) -> None:
        class FakeTtsModel:
            sample_rate = 48000

        class FakeVoxCPM:
            def __init__(self) -> None:
                self.tts_model = FakeTtsModel()
                self.request = None

            def generate(self, **kwargs: object):
                self.request = kwargs
                return np.array([0.0, 0.5, -0.5, 1.2, -1.2], dtype=np.float32)

        manager = server.ModelManager()
        runtime = FakeVoxCPM()
        manager._find = lambda *args: ("python VoxCPM local cuda", runtime)  # type: ignore[method-assign]

        with tempfile.NamedTemporaryFile(suffix=".wav") as reference, tempfile.NamedTemporaryFile(
            suffix=".wav"
        ) as prompt:
            result = server.handle(
                manager,
                "synthesize",
                {
                    "backend": "voxcpm",
                    "modelPath": "openbmb/VoxCPM2",
                    "text": "Hello local model",
                    "referenceAudioPath": reference.name,
                    "promptAudioPath": prompt.name,
                    "promptText": "Reference text",
                    "stylePrompt": "warm Polish narrator",
                    "cfgValue": 2.2,
                    "inferenceTimesteps": 12,
                    "normalizeText": True,
                    "useGpu": True,
                    "gpuDevice": 0,
                },
            )

        self.assertEqual(result["sampleRate"], 48000)
        self.assertEqual(result["backend"], "python VoxCPM local cuda")
        self.assertEqual(
            base64.b64decode(result["audioBase64"]),
            struct.pack("<hhhhh", 0, 16383, -16383, 32767, -32767),
        )
        self.assertEqual(runtime.request["text"], "(warm Polish narrator)Hello local model")
        self.assertEqual(runtime.request["reference_wav_path"], str(Path(reference.name).resolve()))
        self.assertEqual(runtime.request["prompt_wav_path"], str(Path(prompt.name).resolve()))
        self.assertEqual(runtime.request["prompt_text"], "Reference text")
        self.assertEqual(runtime.request["cfg_value"], 2.2)
        self.assertEqual(runtime.request["inference_timesteps"], 12)
        self.assertTrue(runtime.request["normalize"])

    def test_transcribe_and_align_preserve_missing_audio_path_errors(self) -> None:
        manager = server.ModelManager()
        manager._find = Mock(return_value=("python test cpu", object()))  # type: ignore[method-assign]

        cases = (
            ("transcribe", "Transcription requires an audio path"),
            ("align", "Forced alignment requires an audio path"),
        )
        for operation, message in cases:
            with self.subTest(operation=operation):
                with self.assertRaisesRegex(RuntimeError, message):
                    getattr(manager, operation)({"modelPath": "model"})

    def test_fish_speech_adapter_runs_official_local_inference_engine(self) -> None:
        class FakeServeReferenceAudio:
            def __init__(self, *, audio: bytes, text: str) -> None:
                self.audio = audio
                self.text = text

        class FakeServeTTSRequest:
            def __init__(self, **kwargs: object) -> None:
                self.__dict__.update(kwargs)

        fake_fish = types.ModuleType("fish_speech")
        fake_fish.__path__ = []  # type: ignore[attr-defined]
        fake_fish_utils = types.ModuleType("fish_speech.utils")
        fake_fish_utils.__path__ = []  # type: ignore[attr-defined]
        fake_schema = types.ModuleType("fish_speech.utils.schema")
        fake_schema.ServeReferenceAudio = FakeServeReferenceAudio  # type: ignore[attr-defined]
        fake_schema.ServeTTSRequest = FakeServeTTSRequest  # type: ignore[attr-defined]
        fake_fish_utils.schema = fake_schema  # type: ignore[attr-defined]
        fake_fish.utils = fake_fish_utils  # type: ignore[attr-defined]

        requests: list[object] = []

        class FakeResult:
            code = "final"
            error = None
            audio = (22050, np.array([0.0, 0.5, -0.5, 1.2], dtype=np.float32))

        class FakeEngine:
            def inference(self, request: object):
                requests.append(request)
                yield FakeResult()

        fake_runtime = types.SimpleNamespace(inference_engine=FakeEngine())
        with tempfile.TemporaryDirectory() as temporary_directory:
            reference_path = Path(temporary_directory) / "reference.wav"
            reference_path.write_bytes(b"reference audio")
            with patch.dict(
                "sys.modules",
                {
                    "fish_speech": fake_fish,
                    "fish_speech.utils": fake_fish_utils,
                    "fish_speech.utils.schema": fake_schema,
                },
            ):
                result = server.fish_speech_synthesize(
                    fake_runtime,
                    {
                        "text": "Hello Fish Speech",
                        "promptAudioPath": str(reference_path),
                        "promptText": "Reference",
                        "maxNewTokens": 512,
                        "chunkLength": 240,
                        "topP": 0.75,
                        "repetitionPenalty": 1.2,
                        "temperature": 0.65,
                    },
                    "python Fish Speech local cpu",
                )

        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0].text, "Hello Fish Speech")
        self.assertEqual(requests[0].references[0].text, "Reference")
        self.assertEqual(requests[0].max_new_tokens, 512)
        self.assertEqual(requests[0].chunk_length, 240)
        self.assertEqual(requests[0].top_p, 0.75)
        self.assertEqual(requests[0].repetition_penalty, 1.2)
        self.assertEqual(requests[0].temperature, 0.65)
        self.assertIsNone(requests[0].reference_id)
        self.assertEqual(requests[0].format, "wav")
        self.assertEqual(requests[0].latency, "normal")
        self.assertFalse(requests[0].streaming)
        self.assertEqual(requests[0].use_memory_cache, "off")
        self.assertIsNone(requests[0].seed)
        self.assertEqual(
            base64.b64decode(result["audioBase64"]),
            struct.pack("<4h", 0, 16383, -16383, 32767),
        )
        self.assertEqual(result["sampleRate"], 22050)
        self.assertEqual(result["backend"], "python Fish Speech local cpu")

    def test_fish_speech_server_uses_the_same_synthesis_parameters(self) -> None:
        packed_requests: list[dict[str, object]] = []
        posted_requests: list[dict[str, object]] = []

        def packb(value: dict[str, object]) -> bytes:
            packed_requests.append(value)
            return b"packed-request"

        class FakeResponse:
            ok = True
            status_code = 200
            text = ""

            def __init__(self, content: bytes) -> None:
                self.content = content

        wav_buffer = io.BytesIO()
        with wave.open(wav_buffer, "wb") as wav_file:
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(22050)
            wav_file.writeframes(struct.pack("<2h", 0, 16384))

        def post(endpoint: str, **kwargs: object) -> FakeResponse:
            posted_requests.append({"endpoint": endpoint, **kwargs})
            return FakeResponse(wav_buffer.getvalue())

        fake_ormsgpack = types.ModuleType("ormsgpack")
        fake_ormsgpack.packb = packb  # type: ignore[attr-defined]
        fake_requests = types.ModuleType("requests")
        fake_requests.post = post  # type: ignore[attr-defined]

        with tempfile.TemporaryDirectory() as temporary_directory:
            reference_path = Path(temporary_directory) / "reference.wav"
            reference_path.write_bytes(b"reference audio")
            with patch.dict(
                "sys.modules",
                {"ormsgpack": fake_ormsgpack, "requests": fake_requests},
            ):
                result = server.fish_speech_server_synthesize(
                    {
                        "text": "Hello Fish Speech",
                        "apiUrl": "http://127.0.0.1:8080/v1/tts/",
                        "apiKey": "server-key",
                        "promptAudioPath": str(reference_path),
                        "promptText": "Reference",
                        "maxNewTokens": 512,
                        "chunkLength": 240,
                        "topP": 0.75,
                        "repetitionPenalty": 1.2,
                        "temperature": 0.65,
                    },
                    "python Fish Speech server",
                )

        self.assertEqual(len(packed_requests), 1)
        self.assertEqual(packed_requests[0]["text"], "Hello Fish Speech")
        self.assertEqual(packed_requests[0]["references"][0]["text"], "Reference")  # type: ignore[index]
        self.assertEqual(packed_requests[0]["max_new_tokens"], 512)
        self.assertEqual(packed_requests[0]["chunk_length"], 240)
        self.assertEqual(packed_requests[0]["top_p"], 0.75)
        self.assertEqual(packed_requests[0]["repetition_penalty"], 1.2)
        self.assertEqual(packed_requests[0]["temperature"], 0.65)
        self.assertIsNone(packed_requests[0]["reference_id"])
        self.assertEqual(packed_requests[0]["format"], "wav")
        self.assertEqual(packed_requests[0]["latency"], "normal")
        self.assertFalse(packed_requests[0]["streaming"])
        self.assertEqual(packed_requests[0]["use_memory_cache"], "off")
        self.assertIsNone(packed_requests[0]["seed"])
        self.assertEqual(len(posted_requests), 1)
        self.assertEqual(posted_requests[0]["endpoint"], "http://127.0.0.1:8080/v1/tts")
        self.assertEqual(posted_requests[0]["params"], {"format": "msgpack"})
        self.assertEqual(posted_requests[0]["headers"], {
            "content-type": "application/msgpack",
            "authorization": "Bearer server-key",
        })
        self.assertEqual(base64.b64decode(result["audioBase64"]), struct.pack("<2h", 0, 16384))
        self.assertEqual(result["sampleRate"], 22050)
        self.assertEqual(result["backend"], "python Fish Speech server")

    def test_dots_tts_tokenizer_compatibility_flag_is_forwarded(self) -> None:
        calls = []

        class FakeTokenizer:
            @classmethod
            def from_pretrained(cls, *args, **kwargs):
                calls.append((args, kwargs))
                return object()

        class FakeRuntime:
            @classmethod
            def from_pretrained(cls, model_path, **kwargs):
                FakeTokenizer.from_pretrained(model_path)
                return {"model_path": model_path, "kwargs": kwargs}

        result = server.load_dots_tts_runtime(
            FakeRuntime,
            "checkpoint",
            tokenizer_class=FakeTokenizer,
            precision="bfloat16",
        )

        self.assertEqual(result["model_path"], "checkpoint")
        self.assertEqual(result["kwargs"]["precision"], "bfloat16")
        self.assertTrue(calls[0][1]["fix_mistral_regex"])

    def test_windows_dots_normalizer_fallback_is_available(self) -> None:
        server.prepare_dots_tts_windows_compatibility()
        if server.sys.platform != "win32":
            return

        from tn.chinese.normalizer import Normalizer as ChineseNormalizer
        from tn.english.normalizer import Normalizer as EnglishNormalizer

        self.assertEqual(ChineseNormalizer().normalize("raw text"), "raw text")
        self.assertEqual(EnglishNormalizer().normalize("raw text"), "raw text")

    def test_synthesize_serializes_dots_audio_and_forwards_voice_reference(self) -> None:
        class FakeTensor:
            def detach(self):
                return self

            def float(self):
                return self

            def cpu(self):
                return self

            def numpy(self):
                return np.array([0.0, 0.5, -0.5, 1.2, -1.2], dtype=np.float32)

        class FakeDotsRuntime:
            def __init__(self) -> None:
                self.request = None

            def generate(self, **kwargs):
                self.request = kwargs
                return {"audio": FakeTensor(), "sample_rate": 48000}

        manager = server.ModelManager()
        runtime = FakeDotsRuntime()
        manager._find = lambda *args: ("python dots.tts cpu", runtime)  # type: ignore[method-assign]

        result = server.handle(
            manager,
            "synthesize",
            {
                "modelPath": "models/dots.tts-mf",
                "text": "Hello local model",
                "promptAudioPath": "voice.wav",
                "promptText": "Reference text",
                "language": "EN",
                "numSteps": 4,
                "guidanceScale": 1.2,
                "speakerScale": 1.5,
                "useGpu": False,
                "gpuDevice": 0,
            },
        )

        self.assertEqual(result["sampleRate"], 48000)
        self.assertEqual(result["backend"], "python dots.tts cpu")
        self.assertEqual(
            base64.b64decode(result["audioBase64"]),
            struct.pack("<hhhhh", 0, 16383, -16383, 32767, -32767),
        )
        self.assertEqual(runtime.request["prompt_audio_path"], "voice.wav")
        self.assertEqual(runtime.request["prompt_text"], "Reference text")
        self.assertEqual(runtime.request["language"], "EN")

    def test_fish_speech_forwards_optional_reference_id_and_seed(self) -> None:
        inputs = protocol_helpers._fish_synthesis_inputs(
            {
                "text": "Hello",
                "referenceId": "custom-voice-id",
                "seed": 12345,
            }
        )
        params = protocol_helpers._fish_synthesis_parameters(inputs)
        self.assertEqual(params["reference_id"], "custom-voice-id")
        self.assertEqual(params["seed"], 12345)

    def test_crisperwhisper_forwards_requested_transcription_mode(self) -> None:
        class FakeCrisperModel:
            def __init__(self) -> None:
                self.kwargs = None

            def transcribe(self, audio, **kwargs):
                self.kwargs = kwargs
                return {"text": "Clean text"}

        manager = server.ModelManager()
        model = FakeCrisperModel()
        manager._find = lambda *args: ("python CrisperWhisper cpu", model)  # type: ignore[method-assign]
        with tempfile.NamedTemporaryFile(suffix=".wav") as audio:
            result = manager.transcribe(
                {
                    "asrBackend": "crisperwhisper",
                    "audioPath": audio.name,
                    "expectedText": "Clean text",
                    "transcriptionMode": "intended",
                    "useGpu": False,
                }
            )
        self.assertEqual(model.kwargs["mode"], "intended")
        self.assertEqual(result["transcribedText"], "Clean text")

    def test_transcribe_serializes_crisperwhisper_result(self) -> None:
        class FakeResult:
            text = "Hello, local model."

        class FakeCrisperWhisperModel:
            def __init__(self) -> None:
                self.audio = None
                self.request = None

            def transcribe(self, audio, **kwargs):
                self.audio = audio
                self.request = kwargs
                return FakeResult()

        manager = server.ModelManager()
        runtime = FakeCrisperWhisperModel()
        manager._find = lambda *args: ("python crisperwhisper cpu", runtime)  # type: ignore[method-assign]

        with tempfile.NamedTemporaryFile(suffix=".wav") as audio:
            result = manager.transcribe(
                {
                    "backend": "crisperwhisper",
                    "modelPath": "large",
                    "audioPath": audio.name,
                    "expectedText": "Hello local model",
                    "neighborTexts": [],
                    "language": None,
                    "useGpu": False,
                    "gpuDevice": 0,
                }
            )

        self.assertEqual(result["transcribedText"], "Hello, local model.")
        self.assertEqual(result["backend"], "python crisperwhisper cpu")
        self.assertEqual(runtime.audio, str(Path(audio.name).resolve()))
        self.assertNotIn("language", runtime.request)
        self.assertEqual(runtime.request["mode"], "verbatim")
        self.assertFalse(runtime.request["word_timestamps"])

    def test_transcribe_forwards_explicit_crisperwhisper_language(self) -> None:
        class FakeResult:
            text = "Dzień dobry."

        class FakeCrisperWhisperModel:
            def __init__(self) -> None:
                self.request = None

            def transcribe(self, audio, **kwargs):
                self.request = kwargs
                return FakeResult()

        manager = server.ModelManager()
        runtime = FakeCrisperWhisperModel()
        manager._find = lambda *args: ("python crisperwhisper cpu", runtime)  # type: ignore[method-assign]

        with tempfile.NamedTemporaryFile(suffix=".wav") as audio:
            manager.transcribe(
                {
                    "backend": "crisperwhisper",
                    "modelPath": "large",
                    "audioPath": audio.name,
                    "expectedText": "Dzień dobry",
                    "neighborTexts": [],
                    "language": "pl",
                    "useGpu": False,
                    "gpuDevice": 0,
                }
            )

        self.assertEqual(runtime.request["language"], "pl")

    def test_forced_alignment_serializes_crisperwhisper_words(self) -> None:
        class FakeWord:
            def __init__(self, word: str, start: float, end: float) -> None:
                self.word = word
                self.start = start
                self.end = end

        class FakeResult:
            words = [FakeWord("Dzień", 0.1, 0.4), FakeWord("dobry", 0.4, 0.8)]

        class FakeCrisperWhisperModel:
            def __init__(self) -> None:
                self.audio = None
                self.text = None
                self.request = None

            def forced_align(self, audio, text, **kwargs):
                self.audio = audio
                self.text = text
                self.request = kwargs
                return FakeResult()

        manager = server.ModelManager()
        runtime = FakeCrisperWhisperModel()
        manager._find = lambda *args: ("python crisperwhisper cpu", runtime)  # type: ignore[method-assign]

        with tempfile.NamedTemporaryFile(suffix=".wav") as audio:
            result = manager.align(
                {
                    "backend": "crisperwhisper",
                    "modelPath": "large",
                    "audioPath": audio.name,
                    "text": "Dzień dobry",
                    "language": "pl",
                    "useGpu": False,
                    "gpuDevice": 0,
                }
            )

        self.assertEqual(runtime.audio, str(Path(audio.name).resolve()))
        self.assertEqual(runtime.text, "Dzień dobry")
        self.assertEqual(runtime.request, {"language": "pl"})
        self.assertEqual(
            result,
            {
                "items": [
                    {"text": "Dzień", "startTime": 0.1, "endTime": 0.4},
                    {"text": "dobry", "startTime": 0.4, "endTime": 0.8},
                ],
                "backend": "python crisperwhisper cpu",
            },
        )

    def test_transcribe_serializes_qwen_result_dict(self) -> None:
        class FakeQwenModel:
            def __init__(self) -> None:
                self.request = None

            def transcribe(self, **kwargs):
                self.request = kwargs
                return [{"text": "Hello, Qwen model."}]

        manager = server.ModelManager()
        runtime = FakeQwenModel()
        manager._find = lambda *args: ("python qwen3-asr cpu", runtime)  # type: ignore[method-assign]

        with tempfile.NamedTemporaryFile(suffix=".wav") as audio:
            result = manager.transcribe(
                {
                    "backend": "qwen3-asr",
                    "modelPath": "Qwen/Qwen3-ASR-1.7B",
                    "audioPath": audio.name,
                    "expectedText": "Hello Qwen model",
                    "neighborTexts": [],
                    "language": "en",
                    "useGpu": False,
                    "gpuDevice": 0,
                }
            )

        self.assertEqual(result["transcribedText"], "Hello, Qwen model.")
        self.assertEqual(result["backend"], "python qwen3-asr cpu")
        self.assertEqual(runtime.request["audio"], [str(Path(audio.name).resolve())])
        self.assertEqual(runtime.request["language"], ["English"])
        self.assertFalse(runtime.request["return_time_stamps"])

    def test_transcribe_leaves_qwen_language_automatic_when_not_selected(self) -> None:
        class FakeQwenModel:
            def __init__(self) -> None:
                self.request = None

            def transcribe(self, **kwargs):
                self.request = kwargs
                return [{"text": "Hello, detected language."}]

        manager = server.ModelManager()
        runtime = FakeQwenModel()
        manager._find = lambda *args: ("python qwen3-asr cpu", runtime)  # type: ignore[method-assign]

        with tempfile.NamedTemporaryFile(suffix=".wav") as audio:
            manager.transcribe(
                {
                    "backend": "qwen3-asr",
                    "modelPath": "Qwen/Qwen3-ASR-0.6B",
                    "audioPath": audio.name,
                    "expectedText": "Hello detected language",
                    "neighborTexts": [],
                    "language": None,
                    "useGpu": False,
                    "gpuDevice": 0,
                }
            )

        self.assertIsNone(runtime.request["language"])

    def test_qwen_language_names_preserve_backend_values(self) -> None:
        expected_names = {
            "en": "English",
            "fil": "Filipino",
            "pl": "Polish",
            "yue": "Cantonese",
            "zh": "Chinese",
        }

        for code, expected_name in expected_names.items():
            with self.subTest(code=code):
                self.assertEqual(server.language_name(code), expected_name)

        for code in server.SHARED_CATALOG["languages"]["qwen3-asr"]["codes"]:
            with self.subTest(catalog_code=code):
                self.assertEqual(server.language_name(code), server.SHARED_CATALOG["languages"]["names"][code])

        self.assertEqual(server.language_name("cn"), "Chinese")
        self.assertEqual(server.language_name("haw"), "haw")
        self.assertIsNone(server.language_name(" auto-detect "))

    def test_forced_aligner_requires_a_supported_explicit_language(self) -> None:
        class FakeAlignmentResult:
            items = []

        class FakeForcedAligner:
            def __init__(self) -> None:
                self.request = None

            def align(self, **kwargs):
                self.request = kwargs
                return [FakeAlignmentResult()]

        manager = server.ModelManager()
        runtime = FakeForcedAligner()
        manager._find = lambda *args: ("python qwen3-forced-aligner cpu", runtime)  # type: ignore[method-assign]

        with tempfile.NamedTemporaryFile(suffix=".wav") as audio:
            with self.assertRaisesRegex(RuntimeError, "requires an explicit language"):
                manager.align(
                    {
                        "modelPath": "Qwen/Qwen3-ForcedAligner-0.6B",
                        "audioPath": audio.name,
                        "text": "Hello",
                        "language": None,
                        "useGpu": False,
                        "gpuDevice": 0,
                    }
                )

            result = manager.align(
                {
                    "modelPath": "Qwen/Qwen3-ForcedAligner-0.6B",
                    "audioPath": audio.name,
                    "text": "Hello",
                    "language": "zh",
                    "useGpu": False,
                    "gpuDevice": 0,
                }
            )

        self.assertEqual(result["items"], [])
        self.assertEqual(runtime.request["language"], "Chinese")

    def test_forced_aligner_accepts_all_supported_codes_and_legacy_alias(self) -> None:
        for entry in server.FORCED_ALIGNER_LANGUAGE_ENTRIES:
            code = str(entry["value"])
            expected_name = str(entry["label"])
            with self.subTest(code=code):
                self.assertEqual(server.forced_aligner_language(code), expected_name)

        self.assertEqual(server.forced_aligner_language("cn"), "Chinese")
        with self.assertRaisesRegex(RuntimeError, "does not support language"):
            server.forced_aligner_language("pl")

    def test_gpu_scheduler_exclusively_releases_cached_gpu_models_for_fish_speech(self) -> None:
        manager = server.ModelManager()
        asr_key = "crisperwhisper|large|True|0"
        cpu_key = "whisper|base|False|0"
        manager.models = {
            asr_key: ("python crisperwhisper cuda", object()),
            cpu_key: ("python whisper cpu", object()),
        }
        manager.model_last_used = {asr_key: 1.0, cpu_key: 2.0}

        with patch.object(model_manager, "cuda_available", return_value=True):
            manager._reclaim_gpu_memory("fish-speech", "fishaudio/s2-pro", True, 0)

        self.assertNotIn(asr_key, manager.models)
        self.assertNotIn(asr_key, manager.model_last_used)
        self.assertIn(cpu_key, manager.models)

    def test_fish_speech_forwards_memory_cache_and_extra_references(self) -> None:
        with tempfile.TemporaryDirectory() as temporary_directory:
            primary = Path(temporary_directory) / "primary.wav"
            extra = Path(temporary_directory) / "extra.wav"
            primary.write_bytes(b"primary-wav")
            extra.write_bytes(b"extra-wav")
            inputs = protocol_helpers._fish_synthesis_inputs(
                {
                    "text": "Hello multi ref",
                    "promptAudioPath": str(primary),
                    "promptText": "Primary text",
                    "extraReferences": [
                        {"audioPath": str(extra), "promptText": "Extra text"}
                    ],
                    "useMemoryCache": True,
                }
            )
        params = protocol_helpers._fish_synthesis_parameters(inputs)
        self.assertEqual(params["use_memory_cache"], "on")
        self.assertEqual(
            inputs.references,
            ((b"primary-wav", "Primary text"), (b"extra-wav", "Extra text")),
        )

    def test_voxcpm_reloads_when_denoise_requested_and_forwards_flag(self) -> None:
        calls: list[dict[str, Any]] = []

        class FakeVoxRuntime:
            def __init__(self, denoiser: bool) -> None:
                self.denoiser = denoiser
                self.generate_kwargs = None

            def generate(self, **kwargs):
                self.generate_kwargs = kwargs
                return np.array([0.0, 0.25], dtype=np.float32)

        def fake_load_voxcpm(
            _self,
            _model_path: str,
            _use_gpu: bool,
            _gpu_device: int | None,
            *,
            load_denoiser: bool = False,
        ):
            calls.append({"load_denoiser": load_denoiser})
            return FakeVoxRuntime(load_denoiser)

        with patch.object(model_manager.ModelManager, "_load_voxcpm", fake_load_voxcpm):
            manager = server.ModelManager()
            manager.synthesize(
                {
                    "backend": "voxcpm",
                    "modelPath": "openbmb/VoxCPM2",
                    "text": "Hello",
                    "useGpu": False,
                    "denoise": False,
                }
            )
            manager.synthesize(
                {
                    "backend": "voxcpm",
                    "modelPath": "openbmb/VoxCPM2",
                    "text": "Hello clean",
                    "useGpu": False,
                    "denoise": True,
                }
            )
        self.assertEqual([c["load_denoiser"] for c in calls], [False, True])
        loaded_runtime = manager.models["voxcpm|openbmb/VoxCPM2|False|0"][1]
        self.assertTrue(loaded_runtime.generate_kwargs["denoise"])

    def test_dots_tts_respects_use_gpu_false_when_cuda_is_available(self) -> None:
        calls: list[dict[str, Any]] = []
        fake_torch = types.ModuleType("torch")
        fake_torch.cuda = types.SimpleNamespace(  # type: ignore[attr-defined]
            is_available=lambda: True,
            set_device=lambda _idx: None,
        )
        fake_runtime = types.SimpleNamespace(name="dots-runtime")
        manager = server.ModelManager()
        with (
            patch.dict("sys.modules", {"torch": fake_torch}),
            patch.object(model_manager, "prepare_dots_tts_windows_compatibility"),
            patch.object(model_manager, "import_dots_tts_runtime", return_value=fake_runtime),
            patch.object(
                model_manager,
                "load_dots_tts_runtime",
                side_effect=lambda _rt, _path, **kwargs: calls.append(kwargs) or fake_runtime,
            ),
        ):
            manager._load_dots_tts("models/dots.tts-mf", False, 0)
        self.assertEqual(calls[0]["precision"], "float32")

    def test_whisper_forwards_compute_type_vad_filter_and_initial_prompt(self) -> None:
        load_calls: list[dict[str, Any]] = []
        transcribe_calls: list[dict[str, Any]] = []

        class FakeWhisperModel:
            def transcribe(self, audio, **kwargs):
                transcribe_calls.append({"audio": audio, **kwargs})
                return [types.SimpleNamespace(text="Jan Kowalski")], None

        def fake_load_whisper(
            self_mgr,
            model_path: str,
            use_gpu: bool,
            gpu_device: int | None,
            *,
            compute_type: str | None = None,
        ):
            load_calls.append({"model_path": model_path, "compute_type": compute_type})
            key = server.loaded_model_key("whisper", server.resolve_model_reference(model_path), use_gpu, gpu_device)
            self_mgr._whisper_compute_types[key] = compute_type or "float16"
            return FakeWhisperModel()

        with patch.object(model_manager.ModelManager, "_load_whisper", fake_load_whisper):
            manager = server.ModelManager()
            with tempfile.NamedTemporaryFile(suffix=".wav") as audio:
                result = manager.transcribe(
                    {
                        "backend": "whisper",
                        "modelPath": "base",
                        "audioPath": audio.name,
                        "expectedText": "Jan Kowalski",
                        "whisperComputeType": "int8_float16",
                        "whisperVadFilter": True,
                        "whisperInitialPrompt": "Postacie: Jan Kowalski",
                        "useGpu": True,
                        "gpuDevice": 0,
                    }
                )
        self.assertEqual(load_calls[0]["compute_type"], "int8_float16")
        self.assertTrue(transcribe_calls[0]["vad_filter"])
        self.assertEqual(transcribe_calls[0]["initial_prompt"], "Postacie: Jan Kowalski")
        self.assertEqual(result["transcribedText"], "Jan Kowalski")

    def test_fish_speech_forwards_balanced_latency_when_requested(self) -> None:
        inputs = protocol_helpers._fish_synthesis_inputs(
            {"text": "Fast", "latency": "balanced"}
        )
        params = protocol_helpers._fish_synthesis_parameters(inputs)
        self.assertEqual(params["latency"], "balanced")

    def test_torch_compile_option_triggers_optimize_load_for_supported_backends(self) -> None:
        dots_calls: list[dict[str, Any]] = []
        voxcpm_calls: list[dict[str, Any]] = []

        class FakeAudioTensor:
            def detach(self):
                return self

            def float(self):
                return self

            def cpu(self):
                return self

            def numpy(self):
                return np.array([0.0, 0.25], dtype=np.float32)

        class FakeDotsRuntime:
            def generate(self, **_kwargs):
                return {"audio": FakeAudioTensor(), "sample_rate": 24000}

        class FakeVoxRuntime:
            def generate(self, **_kwargs):
                return np.array([0.0, 0.25], dtype=np.float32)

        def fake_load_dots(_self, model_path: str, _use_gpu: bool, _gpu_device: int | None, *, optimize: bool = False):
            dots_calls.append({"model_path": model_path, "optimize": optimize})
            return FakeDotsRuntime()

        def fake_load_vox(
            _self,
            model_path: str,
            _use_gpu: bool,
            _gpu_device: int | None,
            *,
            load_denoiser: bool = False,
            optimize: bool = False,
        ):
            voxcpm_calls.append({"model_path": model_path, "load_denoiser": load_denoiser, "optimize": optimize})
            return FakeVoxRuntime()

        manager = server.ModelManager()
        with patch.object(model_manager.ModelManager, "_load_dots_tts", fake_load_dots):
            manager.synthesize(
                {
                    "backend": "dots-tts",
                    "modelPath": "dots-studio/dots.tts-mf",
                    "text": "Hej",
                    "useGpu": False,
                    "torchCompile": True,
                }
            )
        self.assertEqual(dots_calls, [{"model_path": "dots-studio/dots.tts-mf", "optimize": True}])

        with patch.object(model_manager.ModelManager, "_load_voxcpm", fake_load_vox):
            manager.synthesize(
                {
                    "backend": "voxcpm",
                    "modelPath": "openbmb/VoxCPM2",
                    "text": "Hej",
                    "useGpu": False,
                    "torchCompile": True,
                }
            )
        self.assertEqual(
            voxcpm_calls,
            [{"model_path": "openbmb/VoxCPM2", "load_denoiser": False, "optimize": True}],
        )

    def test_seed_option_configures_torch_rng_for_dots_and_voxcpm(self) -> None:
        torch_seeds: list[int] = []
        cuda_seeds: list[int] = []
        fake_torch = types.ModuleType("torch")
        fake_torch.manual_seed = lambda val: torch_seeds.append(val)  # type: ignore[attr-defined]
        fake_torch.cuda = types.SimpleNamespace(  # type: ignore[attr-defined]
            is_available=lambda: True,
            manual_seed_all=lambda val: cuda_seeds.append(val),
        )
        with patch.dict("sys.modules", {"torch": fake_torch}):
            applied = protocol_helpers.apply_optional_seed(1337)
            ignored = protocol_helpers.apply_optional_seed("")
        self.assertEqual(applied, 1337)
        self.assertIsNone(ignored)
        self.assertEqual(torch_seeds, [1337])
        self.assertEqual(cuda_seeds, [1337])
