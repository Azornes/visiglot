from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable


@dataclass(frozen=True)
class BackendSpec:
    """Python-side contract for a model family exposed by the backend."""

    package: str
    capabilities: tuple[str, ...]


AdapterLoader = Callable[[str, bool, int | None], Any]
AdapterOperation = Callable[[Any, dict[str, Any], str], dict[str, Any]]


@dataclass(frozen=True)
class RegisteredAdapter:
    """Runtime registration for one built-in or external adapter."""

    backend: str
    package: str
    capabilities: tuple[str, ...]
    catalog: tuple[dict[str, Any], ...] = ()
    loader: AdapterLoader | None = None
    transcribe: AdapterOperation | None = None
    align: AdapterOperation | None = None
    synthesize: AdapterOperation | None = None


class AdapterRegistry:
    """Registry shared by built-in and user-provided Python adapters."""

    def __init__(self) -> None:
        self.adapters: dict[str, RegisteredAdapter] = {}

    def register(
        self,
        backend: str,
        package: str,
        capabilities: tuple[str, ...] | list[str],
        *,
        catalog: tuple[dict[str, Any], ...] | list[dict[str, Any]] = (),
        loader: AdapterLoader | None = None,
        transcribe: AdapterOperation | None = None,
        align: AdapterOperation | None = None,
        synthesize: AdapterOperation | None = None,
    ) -> None:
        backend = str(backend).strip()
        package = str(package).strip()
        if not backend:
            raise ValueError("Adapter backend cannot be empty")
        if not package:
            raise ValueError(f"Adapter {backend} must declare its Python package")
        if backend in self.adapters:
            raise ValueError(f"Adapter {backend} is already registered")
        self.adapters[backend] = RegisteredAdapter(
            backend=backend,
            package=package,
            capabilities=tuple(str(capability) for capability in capabilities),
            catalog=tuple(dict(entry) for entry in catalog),
            loader=loader,
            transcribe=transcribe,
            align=align,
            synthesize=synthesize,
        )

    def register_builtin(
        self,
        backend: str,
        spec: BackendSpec,
        catalog: tuple[dict[str, Any], ...],
        *,
        loader: AdapterLoader,
    ) -> None:
        self.register(backend, spec.package, spec.capabilities, catalog=catalog, loader=loader)

    def get(self, backend: str) -> RegisteredAdapter | None:
        return self.adapters.get(backend)

    @property
    def specs(self) -> dict[str, BackendSpec]:
        return {
            backend: BackendSpec(adapter.package, adapter.capabilities)
            for backend, adapter in self.adapters.items()
        }
