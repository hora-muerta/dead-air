"""Day-1 TTS spike (task 2.1) for VoxCPM2: 3 lines, voices designed from text (no reference clip, no cloning).
Measures load time, peak VRAM and real-time factor; writes WAVs to tools/spike/out/ and results JSON to stdout.
usage: tools/.venv-voxcpm/bin/python tools/spike/voxcpm_spike.py
"""
import json, os, sys, time

import soundfile as sf
import torch
from voxcpm import VoxCPM

OUT = os.path.join(os.path.dirname(__file__), "out")
os.makedirs(OUT, exist_ok=True)

NARRATOR_EN = "(A calm middle-aged male late-night radio host, low warm voice, slow and intimate, slightly worn)"
NARRATOR_ES = "(Locutor mexicano de radio nocturna, hombre de mediana edad, voz grave y cálida, lento e íntimo)"
WHISPER = "(A frightened young woman whispering, breathy, trembling, very quiet)"

LINES = [
    ("voxcpm_narrator_en", NARRATOR_EN + "This is Dead Air, and you are on the sixth floor. The lights are out. The only way out is down."),
    ("voxcpm_narrator_es", NARRATOR_ES + "Esto es La Hora Muerta, y estás en el sexto piso. No hay luz. La única salida es hacia abajo."),
    ("voxcpm_whisper_en", WHISPER + "Don't open the door. Please. It knows your name."),
]

t0 = time.time()
model = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False)
load_s = time.time() - t0
sr = model.tts_model.sample_rate
results = {"engine": "VoxCPM2", "model": "openbmb/VoxCPM2", "gpu": torch.cuda.get_device_name(0), "load_s": round(load_s, 1), "sample_rate": sr, "lines": []}

for name, text in LINES:
    torch.cuda.reset_peak_memory_stats()
    torch.manual_seed(1234)
    t = time.time()
    wav = model.generate(text=text, cfg_value=2.0, inference_timesteps=10)
    gen_s = time.time() - t
    dur = len(wav) / sr
    path = os.path.join(OUT, name + ".wav")
    sf.write(path, wav, sr)
    results["lines"].append({
        "name": name, "file": path, "audio_s": round(dur, 2), "gen_s": round(gen_s, 2),
        "rtf": round(gen_s / dur, 3) if dur else None,
        "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2),
    })
    print(f"{name}: {dur:.1f}s audio in {gen_s:.1f}s", file=sys.stderr)

print(json.dumps(results, indent=2))
