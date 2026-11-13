import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pickLocalVoice } from '../src/adapters/local-voice.ts';
import { speakLiveName, WebAudioSpatialMixer } from '../src/adapters/web-audio-mixer.ts';

// R13.13: the browser voice is used only when it runs on the device.
interface FakeVoice { name: string; lang: string; localService: boolean }
const remoteEn: FakeVoice = { name: 'remote-en', lang: 'en-US', localService: false };
const localEn: FakeVoice = { name: 'local-en', lang: 'en-GB', localService: true };
const localEs: FakeVoice = { name: 'local-es', lang: 'es-MX', localService: true };

describe('pickLocalVoice (R13.13)', () => {
  it('chooses the local voice when a remote voice comes first', () => {
    expect(pickLocalVoice([remoteEn, localEn], 'en')).toBe(localEn);
  });
  it('returns null with only remote voices, with an empty list, and for another language only', () => {
    expect(pickLocalVoice([remoteEn], 'en')).toBeNull();
    expect(pickLocalVoice([], 'en')).toBeNull();
    expect(pickLocalVoice([localEs], 'en')).toBeNull();
  });
});

describe('speakLiveName with no usable local voice (R13.13)', () => {
  const speak = vi.fn();
  let voices: FakeVoice[] = [];
  const caption = { textContent: '' };

  beforeEach(() => {
    speak.mockClear();
    caption.textContent = '';
    vi.stubGlobal('speechSynthesis', { getVoices: () => voices, speak, cancel: vi.fn() });
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  // Mirrors the player: the caption is set from the text first, then the voice is asked to speak it.
  async function say(text: string, lang: 'en' | 'es'): Promise<void> {
    caption.textContent = text;
    await speakLiveName(text, lang, () => {});
  }

  it('only remote voices: the name is not spoken and stays in the caption', async () => {
    voices = [remoteEn];
    await say('Marta, are you there?', 'en');
    expect(speak).not.toHaveBeenCalled();
    expect(caption.textContent).toBe('Marta, are you there?');
  });

  it('a system sentence never reaches speechSynthesis, even with a local voice and no clip', async () => {
    voices = [localEn];
    const mixer = new WebAudioSpatialMixer(null);
    const started = vi.fn();
    expect(await mixer.playNarration('sys/reask/en', 'en', 'Say that again, please.', started)).toBe('missing');
    expect(speak).not.toHaveBeenCalled();
    expect(started).not.toHaveBeenCalled();
  });

  it('a local voice for another language only: nothing is spoken', async () => {
    voices = [localEs];
    await say('Hello', 'en');
    expect(speak).not.toHaveBeenCalled();
    expect(caption.textContent).toBe('Hello');
  });

  it('speaks with the local voice when one exists after a remote one', async () => {
    voices = [remoteEn, localEn];
    const done = speakLiveName('Hello', 'en', () => {});
    expect(speak).toHaveBeenCalledTimes(1);
    const u = speak.mock.calls[0]![0] as { voice: FakeVoice; onend: () => void };
    expect(u.voice).toBe(localEn);
    u.onend();
    await done;
  });
});
