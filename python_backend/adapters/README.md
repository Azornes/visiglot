# External Python model adapters

Place optional model adapters in this directory, or point
`SUBTITLES_TO_DUBBING_ADAPTER_DIRS` at one or more external directories. The
backend loads every `*.py` module that exposes `register(registry)`.

An adapter registers its metadata and implementation without touching Rust:

```python
def load(model_path: str, use_gpu: bool, gpu_device: int | None):
    model = MyModel.from_pretrained(model_path, device="cuda" if use_gpu else "cpu")
    return f"python my-model {'cuda' if use_gpu else 'cpu'}", model


def synthesize(model, request: dict, label: str) -> dict:
    audio, sample_rate = model.generate(request["text"])
    return {
        "audioBase64": encode_pcm(audio),
        "sampleRate": sample_rate,
        "backend": label,
    }


def register(registry):
    registry.register(
        backend="my-model",
        package="my_model_package",
        capabilities=("synthesize",),
        catalog=[{
            "value": "org/my-model",
            "modelId": "org/my-model",
            "label": "My model",
            "group": "External adapters",
            "description": "Provided by a local adapter module.",
            "recommended": False,
            "license": None,
        }],
        loader=load,
        synthesize=synthesize,
    )
```

The callable signatures are:

- `loader(model_path, use_gpu, gpu_device) -> model` or `(label, model)`;
- `transcribe(model, request, label) -> response dictionary`;
- `align(model, request, label) -> response dictionary`;
- `synthesize(model, request, label) -> response dictionary`.

Only provide operations listed in `capabilities`. The module is isolated from
the Rust bridge; invalid modules are logged and skipped so the remaining
backends continue to work.
