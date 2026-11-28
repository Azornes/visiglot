"""No-op replacement for WeTextProcessing's Chinese normalizer on Windows."""


class Normalizer:
    def __init__(self, *args, **kwargs):
        del args, kwargs

    def normalize(self, text: str, *args, **kwargs) -> str:
        del args, kwargs
        return text
