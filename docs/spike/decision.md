# TTS spike results (task 2) · 2026-11-12

Machine: RTX 3080 Ti, 12 GB, Linux. Same three lines, same mastering chain and loudness check as the pipeline.

| Engine | Voice source | Load | RTF | Peak VRAM | Loudness after mastering | Status |
|---|---|---|---|---|---|---|
| VoxCPM2 (`openbmb/VoxCPM2`, Apache-2.0, voxcpm 2.0.3) | designed from a text description, no reference clip | 142 s first load | 0.62 | 5.7 GB | -16.4 to -16.5 LUFS, pass | measured |
| Piper (`en_US-joe-medium` CC0, `es_MX-ald-medium` Unlicense) | stock voices, CPU | ~2 s | CPU, ~2.5 min for the 66 Tower clips | 0 | -16.5 LUFS, pass | in use (interim) |
| ZONOS3-Mini (Apache-2.0 weights, zonos3.cpp MIT) via local ggml/CUDA server | synthetic VoxCPM2 clip as speaker + design controls | 0.4 s warmup | 0.16 | ~4.6 GB (6.1 GB whole GPU incl. desktop) | -16.4 to -16.5 LUFS, pass | **chosen** |

Raw numbers: `voxcpm-results.json`. A/B page while the dev server runs: `/spike/index.html`.

## Earlier note (first pass): why ZONOS3-Mini was not run at first
- Its CUDA server is tested on H100 and needs the CUDA 12.8 toolkit, TileLang kernels and about 9 GB of weights;
  the other path is building the C++/ggml server with Rust and CMake. Too much risk for one evening on a 12 GB Ampere card.
- Its built-in voices are reference clips of unknown origin used for cloning. Our rule is no cloning of real people,
  so we would have to prove each clip is synthetic or licensed. VoxCPM2 designs the voice from text, which avoids that.

## Decision (pending a listening test by the team)
- If the VoxCPM2 voices sound better on headphones: switch `story/cast.json` to VoxCPM2 with fixed text voice
  descriptions and a fixed seed, add a `VoxCpmEngine` adapter, re-render (~66 clips at RTF 0.62, about 7 minutes).
- Fallbacks unchanged: Chatterbox (MIT, watermark), emergency Piper.
- Open: VoxCPM2 voice consistency between clips of the same narrator (design text + seed), to check on the full Tower.

## Update, same night: ZONOS3 made to work (native CUDA build)
- Static read of the upstream repo showed a native ggml runtime besides the H100 server: built with
  `-DGGML_CUDA=ON -DCMAKE_CUDA_ARCHITECTURES=86` (CUDA 13.4, GCC 16) without changes. Warmup 384 ms.
- Language and steering go in the v2 HTTP request (`language`, `controls`), not in the CLI.
- Bundled voices still not used (origin undocumented). The speaker is our synthetic VoxCPM2 host clip.
- Whole Tower, Maze and Booth: 170 clips, 1,341 s of audio, rendered in 292 s; loudness -16.8 to -16.3 LUFS.

## Decision
ZONOS3-Mini is the build engine for the host voice (speed, controls for whisper and fear, Apache-2.0). VoxCPM2 stays
as the tool that designs the synthetic reference voices. Piper stays the CPU fallback. Pending: a headphone listening
pass by the team on the real clips (intelligibility was not machine-checked).
