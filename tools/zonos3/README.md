# ZONOS3-Mini for the build (local, CUDA)

The host voice is rendered at build time with ZONOS3-Mini (Apache-2.0 weights) through its native ggml runtime
(zonos3.cpp, MIT). The player never runs a model. Measured on an RTX 3080 Ti (12 GB): RTF 0.16, about 4.6 GB of VRAM,
170 clips of the three stations in about 5 minutes.

## One-time setup
```bash
export ZONOS3_DIR=$HOME/zonos3            # any folder with ~10 GB free
git clone --recurse-submodules https://github.com/Zyphra/ZONOS3.git "$ZONOS3_DIR/src"
git -C "$ZONOS3_DIR/src" checkout bcb66617512e4d09082438ade8be764af3213327
cd "$ZONOS3_DIR/src/servers/ggml"
cmake -B build-cuda -DGGML_CUDA=ON -DCMAKE_BUILD_TYPE=Release -DCMAKE_CUDA_ARCHITECTURES=86   # 86 = RTX 30xx
cmake --build build-cuda -j
hf download Zyphra/ZONOS3-Mini --include 'gguf/*' --local-dir "$ZONOS3_DIR/weights"
(cd "$ZONOS3_DIR/weights/gguf" && sha256sum -c "$OLDPWD/tools/zonos3/MODELS.sha256")
```
Needs CUDA (tested with 13.4), CMake 3.31+, a C++ compiler and Rust (cargo) for the text normalizer.

## Every build
```bash
tools/zonos3/serve.sh start     # loopback only, random token in $XDG_RUNTIME_DIR/deadair-zonos3/token (0600)
npm run build:audio             # uses ZONOS3 when it answers, else falls back to Piper
tools/zonos3/serve.sh stop
```

## Voices
- No bundled ZONOS3 voice is used: their origin is not documented upstream.
- Speaker references are synthetic clips designed from a text description with VoxCPM2 (`story/voices/host_*.wav`,
  described in `story/cast.json` `referenceOrigin`). ZONOS3 conditions on them in embedding mode, plus design and
  delivery controls (`texture.deep`, `mood.tempo`, and for whispers `delivery.whisper`, `emotions.scared`).
- `build-audio` refuses a ZONOS3 voice without a documented synthetic reference.

## Security notes (see docs/security/2026-11-12-mirror-review.md, H3 and H5)
- The upstream server answers CORS "*"; `serve.sh` always sets an access token so web pages cannot use it.
- `serve.sh` refuses to start if the weights do not match `MODELS.sha256`.
- The server flags are `--gpu --host 127.0.0.1 --port 1919`; never bind it to another interface.
