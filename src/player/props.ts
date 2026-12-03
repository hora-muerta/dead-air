// Prop_Table (radio-visual-polish Requirement 20.3 to 20.5; design "Haunted_Scenery" Prop_Table, D16). Pure: no DOM,
// no clock, no randomness, no I/O. It maps a story soundRef to the Prop_Kind the painter in visualizer.ts draws at that
// source. Every function returns a safe value on bad input and never throws.

export type PropKind =
  | 'drip' | 'tv' | 'elevator' | 'chime' | 'speaker' | 'voice' | 'door' | 'lampBuzz' | 'breath' | 'stairs'
  | 'footsteps' | 'rain' | 'carousel' | 'mirror' | 'gate' | 'wind' | 'phone' | 'onAir' | 'tape' | 'heartbeat'
  | 'dawn' | 'fallback';

export interface PropSpec {
  kind: PropKind;
  /** true for a solid structural Prop (door, stairs, carousel…); false for an environment effect (rain, wind, dawn). */
  structural: boolean;
  /** true only for the ON AIR lamp, the one Prop that uses the Danger_Accent (20.6). */
  danger: boolean;
}

function spec(kind: PropKind, structural: boolean, danger = false): Readonly<PropSpec> {
  return Object.freeze({ kind, structural, danger });
}

// One frozen spec per kind. `structural` marks a Structural_Prop (20.29; design D19): exactly carousel, phone, tv,
// elevator, door, mirror, gate, tape and stairs, the solid objects that stand on the floor. It is false for the
// environment effects (rain, wind, dawn), for the soft non-object effects (breath haze, voice glow, footfall marks,
// heartbeat light) and for the small or wall-hung objects (drip, chime, speaker, lampBuzz, onAir), which stay at
// their source point. onAir keeps `danger: true` (20.6).
const DRIP = spec('drip', false);
const TV = spec('tv', true);
const ELEVATOR = spec('elevator', true);
const CHIME = spec('chime', false);
const SPEAKER = spec('speaker', false);
const VOICE = spec('voice', false);
const DOOR = spec('door', true);
const LAMP_BUZZ = spec('lampBuzz', false);
const BREATH = spec('breath', false);
const STAIRS = spec('stairs', true);
const FOOTSTEPS = spec('footsteps', false);
const RAIN = spec('rain', false);
const CAROUSEL = spec('carousel', true);
const MIRROR = spec('mirror', true);
const GATE = spec('gate', true);
const WIND = spec('wind', false);
const PHONE = spec('phone', true);
const ON_AIR = spec('onAir', false, true);
const TAPE = spec('tape', true);
const HEARTBEAT = spec('heartbeat', false);
const DAWN = spec('dawn', false);
const FALLBACK = spec('fallback', false);

/** The Prop_Table: every soundRef in story/tower.json, story/maze.json and story/booth.json (design table, D16). */
const TABLE: ReadonlyMap<string, Readonly<PropSpec>> = new Map<string, Readonly<PropSpec>>([
  // tower
  ['sfx/drip', DRIP],
  ['sfx/tv_murmur', TV],
  ['sfx/elevator_hum', ELEVATOR],
  ['sfx/chime', CHIME],
  ['sfx/chime_loop', CHIME],
  ['sfx/speaker_voice', SPEAKER],
  ['sfx/voice_calling', VOICE],
  ['sfx/knock_inside', DOOR],
  ['sfx/door_slam_far', DOOR],
  ['sfx/door_rattle', DOOR],
  ['sfx/door_creak', DOOR],
  ['sfx/door_ajar_draft', DOOR],
  ['sfx/light_buzz', LAMP_BUZZ],
  ['sfx/slow_breath', BREATH],
  ['sfx/heavy_breath', BREATH],
  ['amb/stairwell_breath', STAIRS],
  ['sfx/footsteps_stop', FOOTSTEPS],
  ['sfx/footsteps_walk', FOOTSTEPS],
  ['sfx/shuffle_behind', FOOTSTEPS],
  ['amb/rain_street', RAIN],
  // maze
  ['sfx/music_box', CAROUSEL],
  ['sfx/carousel_bells', CAROUSEL],
  ['sfx/mirror_whisper', MIRROR],
  ['sfx/gate_chain', GATE],
  ['amb/fair_wind', WIND],
  // booth
  ['sfx/phone_ring', PHONE],
  ['sfx/phone_line', PHONE],
  ['sfx/on_air_hum', ON_AIR],
  ['sfx/tape_reels', TAPE],
  ['sfx/heartbeat', HEARTBEAT],
  ['amb/dawn_birds', DAWN],
]);

const KNOWN: readonly string[] = Object.freeze([...TABLE.keys()]);

/** Prop_Kind to its frozen spec: the same objects the TABLE holds, so kindSpec(propFor(r).kind) === propFor(r). */
const BY_KIND: ReadonlyMap<PropKind, Readonly<PropSpec>> = new Map<PropKind, Readonly<PropSpec>>(
  [
    DRIP, TV, ELEVATOR, CHIME, SPEAKER, VOICE, DOOR, LAMP_BUZZ, BREATH, STAIRS, FOOTSTEPS, RAIN, CAROUSEL, MIRROR,
    GATE, WIND, PHONE, ON_AIR, TAPE, HEARTBEAT, DAWN, FALLBACK,
  ].map((s) => [s.kind, s]),
);

/** The Prop for a soundRef (20.3, 20.4): a table lookup; an unknown soundRef gives { kind: 'fallback', … }. Pure. */
export function propFor(soundRef: string): PropSpec {
  if (typeof soundRef !== 'string') return FALLBACK;
  return TABLE.get(soundRef) ?? FALLBACK;
}

/** The frozen PropSpec of a Prop_Kind (the same object propFor returns for any soundRef of that kind); an unknown
 *  kind gives the fallback spec. Pure; never throws. The painter reads `structural` and `danger` through it (D19). */
export function kindSpec(kind: PropKind): PropSpec {
  if (typeof kind !== 'string') return FALLBACK;
  return BY_KIND.get(kind) ?? FALLBACK;
}

/** Every soundRef the Prop_Table names (not 'fallback'), for the coverage unit test over story/*.json. */
export function knownSoundRefs(): readonly string[] {
  return KNOWN;
}
