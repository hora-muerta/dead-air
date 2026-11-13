// TtsEngine: text -> WAV file. Build time only; the player never synthesizes on the fly.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CastEntry, Lang } from '../../src/engine/types.ts';

export interface TtsEngine {
  readonly id: string;
  synthesize(text: string, voice: CastEntry, lang: Lang, outWav: string): Promise<void>;
}

/** Thrown when the ZONOS3 server refuses the Session_Token or none exists. Never retried. */
export class TtsAuthError extends Error {
  readonly code = 'auth';
  constructor(message: string) { super(message); this.name = 'TtsAuthError'; }
}

/** Piper via the local venv (tools/setup-tts.sh). CPU fallback and emergency engine. */
export class PiperEngine implements TtsEngine {
  readonly id = 'piper';
  private readonly python: string;
  private readonly voices: string;
  constructor(python = 'tools/.venv/bin/python', voices = 'tools/voices') {
    this.python = python;
    this.voices = voices;
    if (!existsSync(this.python)) throw new Error(`Piper TTS not installed: ${this.python} missing. Run tools/setup-tts.sh`);
  }
  async synthesize(text: string, voice: CastEntry, _lang: Lang, outWav: string): Promise<void> {
    const onnx = join(this.voices, `${voice.model}.onnx`);
    if (!existsSync(onnx)) throw new Error(`voice model missing: ${onnx}. Run tools/setup-tts.sh`);
    // execFileSync with an argument array: no shell, so story text cannot inject commands.
    execFileSync(this.python, ['-m', 'piper', '-m', onnx, '-f', outWav, '--length-scale', '1.12', '--sentence-silence', '0.45'], {
      input: text,
      stdio: ['pipe', 'ignore', 'pipe'],
    });
  }
}

/**
 * ZONOS3-Mini through a LOCAL zonos3-server (tools/zonos3/README.md). Only loopback URLs are accepted: the build never
 * sends the script to a remote service. The speaker is a synthetic reference clip; controls steer design and delivery.
 */
export class Zonos3Engine implements TtsEngine {
  readonly id = 'zonos3';
  private readonly url: string;
  private readonly refCache = new Map<string, string>();
  private readonly auth: Record<string, string>;
  constructor(url = process.env.ZONOS3_URL ?? 'http://127.0.0.1:1919') {
    const u = new URL(url);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) throw new Error(`ZONOS3_URL must be loopback, got ${u.hostname}`);
    this.url = u.origin;
    // Token written by tools/zonos3/serve.sh (0600). Never logged.
    const file = join(process.env.XDG_RUNTIME_DIR ?? tmpdir(), 'deadair-zonos3', 'token');
    const token = process.env.ZONOS3_ACCESS_TOKEN ?? (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');
    this.auth = token ? { authorization: `Bearer ${token}` } : {};
  }
  /** 'ok' when the server answers, 'auth' on HTTP 401/403, 'down' when unreachable or any other failure. */
  async health(): Promise<'ok' | 'down' | 'auth'> {
    try {
      const res = await fetch(`${this.url}/v2/capabilities`, { headers: this.auth, signal: AbortSignal.timeout(3000) });
      if (res.status === 401 || res.status === 403) return 'auth';
      return res.ok ? 'ok' : 'down';
    } catch { return 'down'; }
  }
  async synthesize(text: string, voice: CastEntry, _lang: Lang, outWav: string): Promise<void> {
    if (!this.auth.authorization) throw new TtsAuthError('zonos3 authentication failed: no session token found');
    if (!voice.reference) throw new Error(`voice ${voice.voiceId}: zonos3 needs a synthetic reference clip`);
    let ref = this.refCache.get(voice.reference);
    if (!ref) { ref = readFileSync(voice.reference).toString('base64'); this.refCache.set(voice.reference, ref); }
    const body = JSON.stringify({
      text, language: voice.language ?? 'en_us', stream: false, format: 'wav', seed: voice.seed ?? 1234,
      speaker_audio_base64: ref, speaker_mode: 'embedding', controls: voice.controls ?? null,
      max_tokens: 1500, // ~100 s at 15 Hz: a runaway generation cannot fill the disk; the 90 s check rejects it anyway
    });
    let res: Response | undefined;
    for (let attempt = 1; ; attempt++) {
      try {
        // The server closes connections after each response; 'connection: close' stops undici from reusing a dead socket.
        res = await fetch(`${this.url}/v2/generate`, { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close', ...this.auth }, body, signal: AbortSignal.timeout(180_000) });
        break;
      } catch (e) {
        if (attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 500 * attempt));
      }
    }
    // No retry on auth failures; the message carries the status only, never headers or the token.
    if (res.status === 401 || res.status === 403) throw new TtsAuthError(`zonos3 authentication failed (HTTP ${res.status})`);
    if (!res.ok) throw new Error(`zonos3 ${res.status}: ${(await res.text()).slice(0, 200)}`);
    writeFileSync(outWav, Buffer.from(await res.arrayBuffer()));
  }
}

/** Test double: writes a short silent WAV. */
export class FakeEngine implements TtsEngine {
  readonly id = 'fake';
  async synthesize(text: string, _voice: CastEntry, _lang: Lang, outWav: string): Promise<void> {
    const sr = 16000;
    const n = Math.max(sr / 4, Math.min(sr * 5, text.length * 800));
    const b = Buffer.alloc(44 + n * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28);
    b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
    // Low-level noise so the loudness meter can measure it.
    for (let i = 0; i < n; i++) b.writeInt16LE(Math.round((Math.sin(i / 7) * 0.2) * 32767), 44 + i * 2);
    writeFileSync(outWav, b);
  }
}
