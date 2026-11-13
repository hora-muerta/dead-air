"""Day-1 TTS spike for ZONOS3-Mini through the local zonos3-server (ggml/CUDA build, 127.0.0.1:1919).
The speaker reference is a SYNTHETIC clip designed from text by VoxCPM2 (no real person); ZONOS3 bundled voices are
not used because their origin is not documented. Writes WAVs to tools/spike/out/ and results JSON to stdout.
usage: python3 tools/spike/zonos3_spike.py
"""
import base64, json, os, subprocess, sys, threading, time, urllib.request

URL = "http://127.0.0.1:1919/v2/generate"
OUT = os.path.join(os.path.dirname(__file__), "out")
def b64(p): return base64.b64encode(open(p, "rb").read()).decode()

LINES = [
  ("zonos3_narrator_en", "en_us", "voxcpm_narrator_en.wav", {"texture.deep": 2.0, "mood.tempo": -1.0},
   "This is Dead Air, and you are on the sixth floor. The lights are out. The only way out is down."),
  ("zonos3_narrator_es", "es", "voxcpm_narrator_es.wav", {"texture.deep": 2.0, "mood.tempo": -1.0},
   "Esto es La Hora Muerta, y estás en el sexto piso. No hay luz. La única salida es hacia abajo."),
  ("zonos3_whisper_en", "en_us", "voxcpm_whisper_en.wav", {"delivery.whisper": 4.0, "emotions.scared": 6.0},
   "Don't open the door. Please. It knows your name."),
]

peak = {"mib": 0}
stop = False
def sample_vram():
    while not stop:
        try:
            v = int(subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"], capture_output=True, text=True).stdout.strip())
            peak["mib"] = max(peak["mib"], v)
        except Exception:
            pass
        time.sleep(0.2)
th = threading.Thread(target=sample_vram, daemon=True); th.start()

res = {"engine": "ZONOS3-Mini", "runtime": "zonos3.cpp ggml CUDA sm_86 (commit bcb66617)", "backbone": "backbone-ptq.gguf", "lines": []}
for name, lang, ref, controls, text in LINES:
    body = json.dumps({"text": text, "language": lang, "stream": False, "format": "wav", "seed": 1234,
                       "speaker_audio_base64": b64(os.path.join(OUT, ref)), "speaker_mode": "embedding", "controls": controls}).encode()
    t = time.time()
    req = urllib.request.Request(URL, data=body, headers={"content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        wav = r.read(); seed = r.headers.get("X-Seed")
    gen_s = time.time() - t
    path = os.path.join(OUT, name + ".wav"); open(path, "wb").write(wav)
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True).stdout.strip())
    res["lines"].append({"name": name, "language": lang, "speaker_ref": ref, "controls": controls, "audio_s": round(dur, 2),
                         "gen_s": round(gen_s, 2), "rtf": round(gen_s / dur, 3), "seed": seed})
    print(f"{name}: {dur:.1f}s in {gen_s:.1f}s", file=sys.stderr)
stop = True; th.join(timeout=1)
res["peak_vram_total_gpu_mib"] = peak["mib"]
print(json.dumps(res, indent=2))
