// Layer 1 voice input: Web Speech API, hinted with the node's phrases. Support varies by browser (UNVERIFIED for
// `phrases` and `processLocally`), so every option is feature-detected and the game never depends on it.

import type { IntentRecognizer, RecognizeResult, RecognizerHints } from './recognizer.ts';

interface SRAlternative { transcript: string }
interface SRResultList { length: number; [i: number]: { length: number; [j: number]: SRAlternative } }
interface SR {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  phrases?: unknown;
  onresult: ((e: { results: SRResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SRCtor = new () => SR;

function ctor(): SRCtor | null {
  const w = globalThis as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class WebSpeechRecognizer implements IntentRecognizer {
  readonly id = 'web-speech';
  get available(): boolean { return ctor() !== null; }

  listen(hints: RecognizerHints, signal: AbortSignal): Promise<RecognizeResult> {
    const C = ctor();
    if (!C) return Promise.resolve({ ok: false, reason: 'unsupported' });
    return new Promise((resolve) => {
      const rec = new C();
      let done = false;
      const finish = (r: RecognizeResult) => { if (!done) { done = true; resolve(r); } };
      rec.lang = hints.lang === 'es' ? 'es-MX' : 'en-US';
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 3;
      if ('processLocally' in rec) { try { rec.processLocally = true; } catch { /* not supported */ } }
      const Phrase = (globalThis as unknown as { SpeechRecognitionPhrase?: new (p: string, boost: number) => unknown }).SpeechRecognitionPhrase;
      if (Phrase && 'phrases' in rec) {
        try { rec.phrases = hints.phrases.slice(0, 50).map((p) => new Phrase(p, 5)); } catch { /* not supported */ }
      }
      rec.onresult = (e) => {
        const res = e.results[0];
        const alts: string[] = [];
        if (res) for (let j = 0; j < res.length; j++) { const a = res[j]; if (a) alts.push(a.transcript); }
        finish(alts.length ? { ok: true, transcript: alts[0]!, alternatives: alts } : { ok: false, reason: 'no-speech' });
      };
      rec.onerror = (e) => {
        const map: Record<string, RecognizeResult & { ok: false }> = {
          'no-speech': { ok: false, reason: 'no-speech' },
          'not-allowed': { ok: false, reason: 'not-allowed' },
          'service-not-allowed': { ok: false, reason: 'not-allowed' },
          network: { ok: false, reason: 'network' },
          aborted: { ok: false, reason: 'aborted' },
        };
        finish(map[e.error] ?? { ok: false, reason: 'error' });
      };
      rec.onend = () => finish({ ok: false, reason: 'no-speech' });
      signal.addEventListener('abort', () => { try { rec.stop(); } catch { /* noop */ } }, { once: true });
      try { rec.start(); } catch { finish({ ok: false, reason: 'error' }); }
    });
  }
}
