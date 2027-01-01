"""Unit test verifying mathematical exactness of convert_fish_audio_hf_lora.py."""
from __future__ import annotations

import importlib.util
from pathlib import Path
import sys

import torch

SCRIPT = Path(__file__).resolve().parent / "convert_fish_audio_hf_lora.py"
spec = importlib.util.spec_from_file_location("convert_fish_audio_hf_lora", SCRIPT)
assert spec and spec.loader
mod = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = mod
spec.loader.exec_module(mod)


def main() -> None:
    torch.manual_seed(0)
    d_in, d_q, d_kv, r, alpha = 64, 32, 16, 4, 16.0
    scale = alpha / r

    qa, qb = torch.randn(r, d_in), torch.randn(d_q, r)
    ka, kb = torch.randn(r, d_in), torch.randn(d_kv, r)
    va, vb = torch.randn(r, d_in), torch.randn(d_kv, r)
    oa, ob = torch.randn(r, d_q), torch.randn(d_in, r)
    ga, gb = torch.randn(r, d_in), torch.randn(48, r)
    ua, ub = torch.randn(r, d_in), torch.randn(48, r)
    da, db = torch.randn(r, 48), torch.randn(d_in, r)

    hf = {
        "base_model.model.model.layers.0.self_attn.q_proj.lora_A.weight": qa,
        "base_model.model.model.layers.0.self_attn.q_proj.lora_B.weight": qb,
        "base_model.model.model.layers.0.self_attn.k_proj.lora_A.weight": ka,
        "base_model.model.model.layers.0.self_attn.k_proj.lora_B.weight": kb,
        "base_model.model.model.layers.0.self_attn.v_proj.lora_A.weight": va,
        "base_model.model.model.layers.0.self_attn.v_proj.lora_B.weight": vb,
        "base_model.model.model.layers.0.self_attn.o_proj.lora_A.weight": oa,
        "base_model.model.model.layers.0.self_attn.o_proj.lora_B.weight": ob,
        "base_model.model.model.layers.0.mlp.gate_proj.lora_A.weight": ga,
        "base_model.model.model.layers.0.mlp.gate_proj.lora_B.weight": gb,
        "base_model.model.model.layers.0.mlp.up_proj.lora_A.weight": ua,
        "base_model.model.model.layers.0.mlp.up_proj.lora_B.weight": ub,
        "base_model.model.model.layers.0.mlp.down_proj.lora_A.weight": da,
        "base_model.model.model.layers.0.mlp.down_proj.lora_B.weight": db,
    }

    out, stats = mod.convert_hf_qwen3_to_fish_audio(hf, lora_alpha=alpha, output_dtype="f32")
    assert stats["fused_wqkv_layers"] == 1
    assert stats["mapped_simple_targets"] == 4
    assert stats["total_tensors"] == 15

    # Check exact fused delta equivalence: (alpha_qkv / r_qkv) * (B_qkv @ A_qkv) == cat([dq, dk, dv])
    aqkv = out["text_model.model.layers.0.attention.wqkv.lora_A"]
    bqkv = out["text_model.model.layers.0.attention.wqkv.lora_B"]
    alpha_qkv = float(out["text_model.model.layers.0.attention.wqkv.alpha"].item())
    assert aqkv.shape == (3 * r, d_in)
    assert bqkv.shape == (d_q + 2 * d_kv, 3 * r)
    assert abs(alpha_qkv - 3.0 * alpha) < 1e-6

    expected = torch.cat([(qb @ qa) * scale, (kb @ ka) * scale, (vb @ va) * scale], dim=0)
    actual = (bqkv @ aqkv) * (alpha_qkv / float(aqkv.shape[0]))
    max_err = float((actual - expected).abs().max().item())
    assert max_err < 1e-5, f"Delta mismatch: max_err={max_err}"

    # Verify simple mappings
    for key in (
        "text_model.model.layers.0.attention.wo",
        "text_model.model.layers.0.feed_forward.w1",
        "text_model.model.layers.0.feed_forward.w3",
        "text_model.model.layers.0.feed_forward.w2",
    ):
        assert f"{key}.lora_A" in out and f"{key}.lora_B" in out and f"{key}.alpha" in out

    # Reject partial Q/K/V
    try:
        mod.convert_hf_qwen3_to_fish_audio(
            {
                "base_model.model.model.layers.0.self_attn.q_proj.lora_A.weight": qa,
                "base_model.model.model.layers.0.self_attn.q_proj.lora_B.weight": qb,
            },
            lora_alpha=alpha,
        )
        raise AssertionError("Expected ValueError on partial Q/K/V")
    except ValueError:
        pass

    print(f"OK convert_fish_audio_hf_lora unit test passed (max_err={max_err:.2e})")


if __name__ == "__main__":
    main()
