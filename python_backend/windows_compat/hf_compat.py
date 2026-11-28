"""Windows compatibility patches for Hugging Face Hub downloads."""

from __future__ import annotations

import os
import shutil


def apply_windows_hf_patches() -> None:
    """Ensure Hugging Face Hub downloads work reliably on Windows without Developer Mode."""
    if os.name != "nt":
        return

    os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

    # If HF_HOME is not explicitly defined, resolve ~/.cache/huggingface in case
    # .cache is an NTFS junction or directory symlink pointing to another volume.
    if "HF_HOME" not in os.environ:
        try:
            from pathlib import Path

            cache_candidate = (Path.home() / ".cache" / "huggingface").resolve()
            if cache_candidate.is_dir():
                os.environ["HF_HOME"] = str(cache_candidate)
        except Exception:
            pass

    try:
        import huggingface_hub.file_download as fd

        # On Windows without Developer Mode, symlinks raise WinError 1314.
        # huggingface_hub has a multithreading race in are_symlinks_supported
        # that causes worker threads in ThreadPoolExecutor to attempt os.symlink and fail.
        # Disabling symlinks forces safe, direct copy/move into snapshot directories.
        fd.are_symlinks_supported = lambda cache_dir=None: False

        orig_create_symlink = fd._create_symlink

        def _safe_create_symlink(src: str, dst: str, new_blob: bool = False) -> None:
            try:
                orig_create_symlink(src, dst, new_blob)
            except OSError as error:
                # Catch [WinError 1314] A required privilege is not held by the client
                if getattr(error, "winerror", None) == 1314 or getattr(error, "errno", None) == 1314:
                    abs_src = os.path.abspath(os.path.expanduser(src))
                    abs_dst = os.path.abspath(os.path.expanduser(dst))
                    if new_blob:
                        shutil.move(abs_src, abs_dst, copy_function=fd._copy_no_matter_what)
                    else:
                        shutil.copyfile(abs_src, abs_dst)
                else:
                    raise

        fd._create_symlink = _safe_create_symlink
    except Exception:
        pass

