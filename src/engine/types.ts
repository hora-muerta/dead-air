// World schema and engine types. Source of truth: design.md, "Engine core" and "Data Models".

export type Lang = 'en' | 'es';
export const LANGS: readonly Lang[] = ['en', 'es'];
export type Level = 1 | 2 | 3;
export const LEVELS: readonly Level[] = [1, 2, 3];
export type Heading = 0 | 90 | 180 | 270;

/** Metres, right-handed, +y up. Heading 0 faces -z. One floor is 3 m. */
export interface Vec3 { x: number; y: number; z: number }

export interface SourceSpec {
  id: string;
  soundRef: string;
  position: Vec3;
  loop: boolean;
  gain: number; // 0..1
  refDistance: number; // metres
  rolloff: number;
  /** A moving source (a creature, the carousel bells): circles `position` as its center. Never used on narration. */
  orbit?: { radius: number; periodSec: number };
}

/** Per world reverb (Req 11.4). */
export interface Acoustics { reverbRef: string; wetGain: number }

export interface Asset {
  audio: string; // ref in the manifest
  transcript: string; // caption text
  durationSec: number; // filled by the pipeline, <= 90
}

export interface Route { minIntensity: Level; maxIntensity: Level; target: string }

export interface Exit {
  id: string;
  headingDeg: Heading;
  verb: 'walk' | 'descend' | 'ascend' | 'open' | 'press';
  routes: Route[]; // first match wins
  oneWay?: true; // a way back is not required (Req 16.2)
  requiresLock?: string; // id of the lock on this same node; the exit is closed until the lock is solved
  returnExitId?: string; // exit at the target that comes back here
  phrases: Record<Lang, string[]>;
}

export interface HintStep { afterIdleSec: number; text: Record<Lang, string>; audio: Record<Lang, string> }

export interface AllowedIntent {
  intent: 'turn' | 'advance' | 'go' | 'act' | 'listen';
  exitId?: string; // required for 'go'
  deltaDeg?: 90 | -90; // required for 'turn' (addition to design.md: voice needs a direction)
  phrases: Record<Lang, string[]>;
}

/**
 * A lock that opens by listening (team proposal, rule 1 and 2). The engine decides; answers live only in data.
 * Answers are matched after normalizeAnswer (case, accents, number words -> digits). Solving takes `opensExitId`.
 */
export interface Lock {
  id: string;
  opensExitId: string;
  answers: Record<Lang, string[]>;
  acceptPlayerName?: true; // the Booth: saying your own name (if given) also solves it
  prompt: Record<Lang, Asset>; // played when the player tries the closed exit
  solved: Record<Lang, Asset>;
  wrong: Record<Lang, Asset>;
}

export interface Node {
  id: string;
  position: Vec3;
  intensity: Level;
  calmerNodeId?: string; // required when intensity > 1
  narration: Record<Lang, Asset>;
  ambienceRef?: string;
  sources: SourceSpec[];
  exits: Exit[];
  hints: HintStep[];
  intents: AllowedIntent[];
  ending?: { id: string; escaped: boolean };
  lock?: Lock;
  bulletin?: true; // entering this node replays the 3 a.m. bulletin
}

export type WorldId = 'tower' | 'maze' | 'booth' | 'cemetery';

/** The 3 a.m. bulletin. The player's name and city are spoken between intro and outro, live, never pre-generated. */
export interface Bulletin { intro: Record<Lang, Asset>; outro: Record<Lang, Asset>; noName: Record<Lang, Asset> }

export interface World {
  schemaVersion: 1;
  id: WorldId;
  title: Record<Lang, string>;
  startNodeId: string;
  acoustics: Acoustics;
  contentNotice: Record<Lang, string>;
  nodes: Record<string, Node>;
  dial: number; // frequency on the radio, e.g. 88.3
  narrationStyle: 'radio' | 'behind'; // inside the radio (band-limited) or behind the listener's head
  echo?: true; // turning gives an echo cue: long toward an opening, dead toward a wall (the Mirror Maze)
  bulletin?: Bulletin;
  bulletinAtStart?: true;
}

export type Intent =
  | { type: 'turn'; deltaDeg: 90 | -90 }
  | { type: 'advance' }
  | { type: 'go'; exitId: string }
  | { type: 'act' }
  | { type: 'listen' }
  | { type: 'repeat' }
  | { type: 'menu' }
  | { type: 'help' }
  | { type: 'set_lang'; lang: Lang }
  | { type: 'set_intensity'; level: Level }
  | { type: 'ambiguous'; candidates: string[] }
  | { type: 'none' }
  | { type: 'tick'; dtSec: number }
  | { type: 'answer'; text: string }; // a spoken or typed answer to the lock at this node

export type Cue = 'bump' | 'turn' | 'gesture_ok' | 'gesture_fail' | 'mic_on' | 'mic_off' | 'echo_open' | 'echo_wall' | 'unlock' | 'locked';

/** Structured tag on a system announce, so the Player can map it to Line_Ids without parsing text. */
export type SysSay =
  | { kind: 'no_way' }
  | { kind: 'no_exits' }
  | { kind: 'options'; exitIds: string[] }
  | { kind: 'exit'; exitId: string }
  | { kind: 'intensity'; level: Level };

export type EngineEvent =
  | { kind: 'play_narration'; ref: string }
  | { kind: 'set_scene'; nodeId: string }
  | { kind: 'set_listener'; facingDeg: number }
  | { kind: 'play_cue'; cue: Cue }
  | { kind: 'reask' }
  | { kind: 'offer_options'; exitIds: string[] }
  | { kind: 'clarify'; candidates: string[] }
  | { kind: 'play_hint'; ref: string }
  | { kind: 'announce'; text: string; sys?: SysSay }
  | { kind: 'show_menu' }
  | { kind: 'ending'; endingId: string; escaped: boolean }
  | { kind: 'bulletin' }
  | { kind: 'lock_open'; lockId: string };

export interface GameState {
  worldId: string;
  nodeId: string;
  facingDeg: Heading;
  lang: Lang;
  intensity: Level;
  visited: string[];
  idleSec: number;
  hintsGiven: number;
  unmatchedCount: number;
  ended: null | { endingId: string; escaped: boolean };
  unlocked: string[]; // solved lock ids
  /** Optional, browser-only. Never sent to any server (see docs/security). */
  playerName: string | null;
  events: EngineEvent[]; // effects of the LAST step only
}

export interface ManifestEntry {
  ref: string;
  file: string;
  durationSec: number;
  integratedLufs: number;
  voiceId: string;
  sha256: string;
  /** sha256 of the render inputs (engine, voice, text, mastering version). Absent on entries not yet backfilled. */
  renderKey?: string;
}

export type LineKind = 'world_clip' | 'system_phrase' | 'bulletin_stinger';
/** One text the game speaks in one language. `id` is the audio ref and ends in the language. */
export interface Line {
  id: string;
  lang: Lang;
  kind: LineKind;
  text: string; // 1..700 characters
  /** '<world>/<node>': narration and hints only. */
  scene?: string;
  /** World clips only: where `durationSec` is recorded. */
  asset?: Asset;
}

/** `story/system-lines.json`. Exit labels are not stored here; they come from the worlds. */
export interface SystemLinesFile {
  schemaVersion: 1;
  lines: { key: string; kind: 'system_phrase' | 'bulletin_stinger'; text: Record<Lang, string> }[];
  durationSec: Record<string, number>;
}

export interface CastEntry {
  voiceId: string;
  engine: 'piper' | 'kokoro' | 'zonos3' | 'voxcpm' | 'qwen3-tts' | 'chatterbox' | 'other';
  model: string;
  lang: Lang;
  license: string;
  clonesRealPerson: false;
  /** ZONOS3: a synthetic reference clip (never a recording of a real person) plus design and delivery controls. */
  reference?: string;
  referenceOrigin?: string;
  controls?: Record<string, number>;
  language?: string; // engine language code, e.g. en_us, es
  seed?: number;
}
