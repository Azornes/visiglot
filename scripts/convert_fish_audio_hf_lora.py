#!/usr/bin/env python3
"""Convert a Hugging Face PEFT Qwen3 LoRA adapter (fish-s2-pro) into audio.cpp fish_audio format.

Performs an exact block-diagonal fusion of separate (q_proj, k_proj, v_proj) LoRA factors into
a single `wqkv` adapter while preserving the exact matrix delta:

    A_qkv = cat([A_q, A_k, A_v], dim=0)             # [r_q + r_k + r_v, d_in]
    B_qkv = block_diag(B_q, B_k, B_v)               # [d_q + d_k + d_v, r_q + r_k + r_v]
    alpha_qkv = alpha * (r_q + r_k + r_v) / r_orig  # keeps (alpha_qkv / r_qkv) == (alpha / r_orig)

Maps remaining Qwen3 projections to Fish Speech / audio.cpp names:
  self_attn.o_proj -> attention.wo
  mlp.gate_proj    -> feed_forward.w1
  mlp.up_proj      -> feed_forward.w3
  mlp.down_proj    -> feed_forward.w2

Writes `<target>.lora_A`, `<target>.lora_B`, and `<target>.alpha` (float32 scalar) with
safetensors metadata `{"format": "pt", "family": "fish_audio"}`, matching
`tools/lora/prepare_fish_audio_adapter.py`.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import Dict, Tuple

import torch
from safetensors import safe_open
from safetensors.torch import save_file

LAYER_KEY_RE = re.compile(
    r"^(?:base_model\.model\.)?(?:text_model\.)?(?:model\.)?layers\.(\d+)\."
    r"(self_attn\.(?:q_proj|k_proj|v_proj|o_proj)|mlp\.(?:gate_proj|up_proj|down_proj))\."
    r"lora_([AB])(?:\.weight)?$"
)

SIMPLE_MAP = {
    "self_attn.o_proj": "attention.wo",
    "mlp.gate_proj": "feed_forward.w1",
    "mlp.up_proj": "feed_forward.w3",
    "mlp.down_proj": "feed_forward.w2",
}


def load_hf_peft_adapter(adapter_dir: Path) -> Tuple[Dict[str, torch.Tensor], float]:
    """Load adapter_model.safetensors and training lora_alpha from adapter_config.json."""
    cfg_path = adapter_dir / "adapter_config.json"
    st_path = adapter_dir / "adapter_model.safetensors"
    if not st_path.is_file():
        raise FileNotFoundError(f"Missing adapter_model.safetensors in {adapter_dir}")
    alpha = None
    if cfg_path.is_file():
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
        if "lora_alpha" in cfg:
            alpha = float(cfg["lora_alpha"])
    if alpha is None:
        raise ValueError(f"Missing lora_alpha in {cfg_path}; pass --alpha explicitly.")
    tensors: Dict[str, torch.Tensor] = {}
    with safe_open(str(st_path), framework="pt", device="cpu") as f:
        for k in f.keys():
            tensors[k] = f.get_tensor(k)
    return tensors, alpha


def convert_hf_qwen3_to_fish_audio(
    hf_tensors: Dict[str, torch.Tensor],
    lora_alpha: float,
    target_prefix: str = "",
    output_dtype: str = "preserve",
) -> Tuple[Dict[str, torch.Tensor], dict]:
    """Convert HF Qwen3 PEFT LoRA tensors into audio.cpp fish_audio fused wqkv tensors."""
    if not (lora_alpha > 0.0 and torch.isfinite(torch.tensor(lora_alpha))):
        raise ValueError(f"lora_alpha must be positive and finite, got {lora_alpha}")

    by_layer: Dict[int, Dict[str, Dict[str, torch.Tensor]]] = {}
    unmatched = []
    for key, tensor in hf_tensors.items():
        m = LAYER_KEY_RE.match(key)
        if not m:
            unmatched.append(key)
            continue
        layer_idx = int(m.group(1))
        part = m.group(2)
        factor = m.group(3)
        by_layer.setdefault(layer_idx, {}).setdefault(part, {})[factor] = tensor
    if unmatched:
        raise ValueError(f"Unrecognized HF LoRA keys (showing up to 5): {unmatched[:5]}")
    if not by_layer:
        raise ValueError("No HF Qwen3 layer LoRA tensors found in input adapter.")

    def cast_tensor(t: torch.Tensor) -> torch.Tensor:
        if output_dtype == "f32":
            return t.to(torch.float32).contiguous()
        if output_dtype == "bf16":
            return t.to(torch.bfloat16).contiguous()
        if output_dtype == "f16":
            return t.to(torch.float16).contiguous()
        return t.contiguous()

    out: Dict[str, torch.Tensor] = {}
    fused_qkv_layers = 0
    mapped_simple = 0
    prefix = target_prefix.strip().strip(".")
    layer_base = f"{prefix}.layers" if prefix else "layers"

    for li in sorted(by_layer):
        parts = by_layer[li]
        qkv_names = ("self_attn.q_proj", "self_attn.k_proj", "self_attn.v_proj")
        present_qkv = [p for p in qkv_names if p in parts]
        if present_qkv:
            if len(present_qkv) != 3:
                missing = [p for p in qkv_names if p not in parts]
                raise ValueError(
                    f"Layer {li} has partial Q/K/V LoRA ({present_qkv}); missing {missing}."
                )
            qa, qb = parts["self_attn.q_proj"]["A"], parts["self_attn.q_proj"]["B"]
            ka, kb = parts["self_attn.k_proj"]["A"], parts["self_attn.k_proj"]["B"]
            va, vb = parts["self_attn.v_proj"]["A"], parts["self_attn.v_proj"]["B"]

            ranks = [int(qa.shape[0]), int(ka.shape[0]), int(va.shape[0])]
            if len(set(ranks)) != 1:
                raise ValueError(
                    f"Layer {li} has unequal Q/K/V ranks {ranks}; equal rank is required for exact scalar alpha fusion."
                )
            if not (qa.shape[1] == ka.shape[1] == va.shape[1]):
                raise ValueError(f"Layer {li} Q/K/V input dims do not match.")
            for label, a, b in (("q", qa, qb), ("k", ka, kb), ("v", va, vb)):
                if a.ndim != 2 or b.ndim != 2 or a.shape[0] != b.shape[1]:
                    raise ValueError(f"Layer {li} {label}_proj invalid LoRA shapes: A={tuple(a.shape)}, B={tuple(b.shape)}")

            work_dtype = torch.promote_types(
                torch.promote_types(qa.dtype, ka.dtype),
                torch.promote_types(va.dtype, torch.promote_types(qb.dtype, torch.promote_types(kb.dtype, vb.dtype))),
            )
            a_fused = torch.cat([qa.to(work_dtype), ka.to(work_dtype), va.to(work_dtype)], dim=0)
            total_out = int(qb.shape[0] + kb.shape[0] + vb.shape[0])
            total_r = sum(ranks)
            b_fused = torch.zeros((total_out, total_r), dtype=work_dtype)
            row_off = 0
            col_off = 0
            for b in (qb, kb, vb):
                rows, cols = int(b.shape[0]), int(b.shape[1])
                b_fused[row_off : row_off + rows, col_off : col_off + cols] = b.to(work_dtype)
                row_off += rows
                col_off += cols

            target = f"{layer_base}.{li}.attention.wqkv"
            out[f"{target}.lora_A"] = cast_tensor(a_fused)
            out[f"{target}.lora_B"] = cast_tensor(b_fused)
            # Multiply alpha by 3 so (alpha_fused / (3r)) == (alpha / r)
            out[f"{target}.alpha"] = torch.tensor(float(lora_alpha) * 3.0, dtype=torch.float32)
            fused_qkv_layers += 1

        for hf_part, fish_part in SIMPLE_MAP.items():
            if hf_part not in parts:
                continue
            a = parts[hf_part]["A"]
            b = parts[hf_part]["B"]
            if a.ndim != 2 or b.ndim != 2 or a.shape[0] != b.shape[1]:
                raise ValueError(f"Layer {li} {hf_part} invalid LoRA shapes: A={tuple(a.shape)}, B={tuple(b.shape)}")
            target = f"{layer_base}.{li}.{fish_part}"
            out[f"{target}.lora_A"] = cast_tensor(a)
            out[f"{target}.lora_B"] = cast_tensor(b)
            out[f"{target}.alpha"] = torch.tensor(float(lora_alpha), dtype=torch.float32)
            mapped_simple += 1

    stats = {
        "layers": len(by_layer),
        "fused_wqkv_layers": fused_qkv_layers,
        "mapped_simple_targets": mapped_simple,
        "total_targets": fused_qkv_layers + mapped_simple,
        "total_tensors": len(out),
        "prefix": prefix,
        "source_alpha": float(lora_alpha),
        "wqkv_alpha": float(lora_alpha) * 3.0,
    }
    return out, stats


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="HF PEFT adapter directory (containing adapter_model.safetensors)")
    parser.add_argument("--output", type=Path, required=True, help="Output audio.cpp fish_audio .safetensors path")
    parser.add_argument("--alpha", type=float, default=None, help="Override training lora_alpha from adapter_config.json")
    parser.add_argument(
        "--prefix",
        type=str,
        default="",
        help="Target module prefix (default: '' matching audio.cpp prepare_fish_audio_adapter.py -> layers.N.*)",
    )
    parser.add_argument("--dtype", choices=("preserve", "f32", "bf16", "f16"), default="preserve")
    parser.add_argument("--overwrite", action="store_true")
    args = parser.parse_args()

    if args.output.exists() and not args.overwrite:
        parser.error(f"Output already exists (pass --overwrite): {args.output}")

    hf_tensors, cfg_alpha = load_hf_peft_adapter(args.input)
    alpha = cfg_alpha if args.alpha is None else float(args.alpha)
    converted, stats = convert_hf_qwen3_to_fish_audio(
        hf_tensors,
        lora_alpha=alpha,
        target_prefix=args.prefix,
        output_dtype=args.dtype,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    save_file(converted, str(args.output), metadata={"format": "pt", "family": "fish_audio"})
    print(json.dumps({"output": str(args.output), **stats}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
