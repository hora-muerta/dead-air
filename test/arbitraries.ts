import fc from 'fast-check';
import type { Exit, Intent, Lang, Level, Node, World } from '../src/engine/types.ts';

const asset = (id: string, lang: Lang) => ({ audio: `t/${id}/${lang}`, transcript: `${id} ${lang}`, durationSec: 10 });

export function mkNode(id: string, exits: Exit[], extra: Partial<Node> = {}): Node {
  return {
    id,
    position: { x: 0, y: 0, z: 0 },
    intensity: 1,
    narration: { en: asset(id, 'en'), es: asset(id, 'es') },
    sources: [{ id: `${id}_s`, soundRef: 'drip', position: { x: 1, y: 0, z: -1 }, loop: true, gain: 0.5, refDistance: 1, rolloff: 1 }],
    exits,
    hints: extra.ending
      ? []
      : [
          { afterIdleSec: 20, text: { en: 'hint one', es: 'pista uno' }, audio: { en: `h/${id}/1/en`, es: `h/${id}/1/es` } },
          { afterIdleSec: 45, text: { en: 'hint two', es: 'pista dos' }, audio: { en: `h/${id}/2/en`, es: `h/${id}/2/es` } },
        ],
    intents: [
      { intent: 'turn', deltaDeg: -90, phrases: { en: ['turn left'], es: ['gira a la izquierda'] } },
      { intent: 'turn', deltaDeg: 90, phrases: { en: ['turn right'], es: ['gira a la derecha'] } },
      { intent: 'listen', phrases: { en: ['listen'], es: ['escucha'] } },
    ],
    ...extra,
  };
}

export function mkExit(id: string, headingDeg: Exit['headingDeg'], routes: Exit['routes'], opts: Partial<Exit> = {}): Exit {
  return { id, headingDeg, verb: 'walk', routes, phrases: { en: [`take ${id}`], es: [`toma ${id}`] }, ...opts };
}

const all = (target: string): Exit['routes'] => [{ minIntensity: 1, maxIntensity: 3, target }];

export function mkWorld(nodes: Node[], startNodeId: string): World {
  return {
    schemaVersion: 1,
    id: 'tower',
    title: { en: 'T', es: 'T' },
    startNodeId,
    acoustics: { reverbRef: 'ir/stair', wetGain: 0.4 },
    contentNotice: { en: 'notice', es: 'aviso' },
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
    dial: 88.3,
    narrationStyle: 'radio',
  };
}

/** A valid world: a chain of floors, optional one-way steps, side rooms with intensity variants, one escape. */
export const arbValidWorld: fc.Arbitrary<World> = fc
  .record({
    len: fc.integer({ min: 1, max: 6 }),
    oneWay: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
    side: fc.array(fc.constantFrom<0 | 2 | 3>(0, 2, 3), { minLength: 6, maxLength: 6 }),
    badEnding: fc.boolean(),
  })
  .map(({ len, oneWay, side, badEnding }) => {
    const nodes: Node[] = [];
    for (let i = 0; i < len; i++) {
      const exits: Exit[] = [];
      const id = `n${i}`;
      if (i < len - 1) {
        const ow = oneWay[i]!;
        exits.push(mkExit('down', 0, all(`n${i + 1}`), ow ? { oneWay: true, verb: 'descend' } : { returnExitId: 'up', verb: 'descend' }));
      } else {
        exits.push(mkExit('down', 0, all('end_ok'), { oneWay: true, verb: 'open' }));
      }
      if (i > 0 && !oneWay[i - 1]) exits.push(mkExit('up', 180, all(`n${i - 1}`), { returnExitId: 'down', verb: 'ascend' }));
      const sv = side[i]!;
      if (sv) {
        const calm = `calm${i}`;
        const strong = `strong${i}`;
        const routes: Exit['routes'] =
          sv === 2
            ? [{ minIntensity: 1, maxIntensity: 1, target: calm }, { minIntensity: 2, maxIntensity: 3, target: strong }]
            : [{ minIntensity: 1, maxIntensity: 2, target: calm }, { minIntensity: 3, maxIntensity: 3, target: strong }];
        exits.push(mkExit('side', 90, routes, { returnExitId: 'back', verb: 'open' }));
        nodes.push(mkNode(calm, [mkExit('back', 180, all(id), { returnExitId: 'side' })]));
        nodes.push(mkNode(strong, [mkExit('back', 180, all(id), { returnExitId: 'side' })], { intensity: sv, calmerNodeId: calm }));
      }
      if (i === 0 && badEnding) exits.push(mkExit('lift', 270, all('end_bad'), { oneWay: true, verb: 'press' }));
      nodes.push(mkNode(id, exits, { position: { x: 0, y: 0 - 3 * i, z: 0 } }));
    }
    nodes.push(mkNode('end_ok', [], { ending: { id: 'escape', escaped: true } }));
    if (badEnding) nodes.push(mkNode('end_bad', [], { ending: { id: 'lift', escaped: false } }));
    return mkWorld(nodes, 'n0');
  });

/** Arbitrary graph (all level 1) with possibly dangling targets, dead ends, unreachable nodes, missing start. */
export const arbWorld: fc.Arbitrary<World> = fc
  .record({
    n: fc.integer({ min: 1, max: 7 }),
    edges: fc.array(fc.tuple(fc.nat(7), fc.nat(8)), { maxLength: 16 }),
    endings: fc.array(fc.tuple(fc.nat(7), fc.boolean()), { maxLength: 3 }),
    start: fc.nat(8),
  })
  .map(({ n, edges, endings, start }) => {
    const ends = new Map<number, boolean>();
    for (const [i, esc] of endings) if (i < n) ends.set(i, esc);
    const nodes: Node[] = [];
    for (let i = 0; i < n; i++) {
      const exits: Exit[] = ends.has(i)
        ? []
        : edges
            .filter(([a]) => a === i)
            .map(([, b], k) => mkExit(`e${k}`, 0, all(`n${b}`), { oneWay: true }));
      nodes.push(mkNode(`n${i}`, exits, ends.has(i) ? { ending: { id: `end${i}`, escaped: ends.get(i)! } } : {}));
    }
    return mkWorld(nodes, `n${start}`);
  });

export const arbLevel: fc.Arbitrary<Level> = fc.constantFrom<Level>(1, 2, 3);

export const arbIntent: fc.Arbitrary<Intent> = fc.oneof(
  fc.constantFrom<Intent>(
    { type: 'turn', deltaDeg: 90 },
    { type: 'turn', deltaDeg: -90 },
    { type: 'advance' },
    { type: 'act' },
    { type: 'listen' },
    { type: 'repeat' },
    { type: 'menu' },
    { type: 'help' },
    { type: 'none' },
    { type: 'set_lang', lang: 'en' },
    { type: 'set_lang', lang: 'es' },
  ),
  fc.constantFrom('down', 'up', 'side', 'back', 'lift', 'nope').map((exitId): Intent => ({ type: 'go', exitId })),
  arbLevel.map((level): Intent => ({ type: 'set_intensity', level })),
  fc.double({ min: 0, max: 60, noNaN: true }).map((dtSec): Intent => ({ type: 'tick', dtSec })),
  fc.array(fc.string(), { maxLength: 3 }).map((candidates): Intent => ({ type: 'ambiguous', candidates })),
);

export const arbIntentSequence = fc.array(arbIntent, { maxLength: 40 });

export const arbBcp47 = fc.oneof(
  fc.constantFrom('es', 'es-MX', 'ES-mx', 'es_ES', 'en', 'en-US', 'fr-FR', 'pt-BR', '', 'x', 'esp', 'e-s'),
  fc.string(),
);

/** Adds noise that the matcher must ignore: case, accents, spaces, trailing punctuation. */
export const arbNoisy = (phrase: string) =>
  fc
    .record({ upper: fc.boolean(), spaces: fc.integer({ min: 1, max: 3 }), punct: fc.constantFrom('', '.', '!', '?', '...', ','), accent: fc.boolean() })
    .map(({ upper, spaces, punct, accent }) => {
      let p = phrase.split(' ').join(' '.repeat(spaces));
      if (accent) p = p.replace(/a/g, 'á').replace(/e/g, 'é');
      if (upper) p = p.toUpperCase();
      return `  ${p}${punct} `;
    });

export const arbRawModelOutput: fc.Arbitrary<unknown> = fc.oneof(
  fc.jsonValue(),
  fc.string(),
  fc.constant(null),
  fc.constant(''),
  fc.constantFrom('go:down', 'go:nope', 'turn:90', 'listen', 'none', 'advance', 'act', '__proto__').map((intent) => ({ intent })),
  fc.constantFrom('go:down', 'listen').map((intent) => JSON.stringify({ intent })),
  fc.record({ intent: fc.string(), extra: fc.anything() }),
);

export const arbClip = fc.record({
  durationSec: fc.oneof(fc.constantFrom(0, 89.999, 90, 90.0001, 120, -1, Number.NaN, Infinity), fc.double({ min: -10, max: 200 })),
  lufs: fc.oneof(fc.constantFrom(-19, -15, -19.0001, -14.9999, -16, -23, 0, Number.NaN, -Infinity), fc.double({ min: -40, max: 5 })),
});

/** A valid world whose escape exit is behind a lock with a random digit code (2 to 4 digits). */
export const arbLockedWorld = fc
  .record({ w: arbValidWorld, code: fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 2, maxLength: 4 }) })
  .map(({ w, code }) => {
    const world: World = structuredClone(w);
    const last = Object.values(world.nodes).find((n) => n.exits.some((e) => e.routes.some((r) => r.target === 'end_ok')))!;
    const exit = last.exits.find((e) => e.routes.some((r) => r.target === 'end_ok'))!;
    exit.requiresLock = 'gate';
    const a = (k: string) => ({ en: { audio: `l/${k}/en`, transcript: k, durationSec: 2 }, es: { audio: `l/${k}/es`, transcript: k, durationSec: 2 } });
    const answer = code.join(' ');
    last.lock = { id: 'gate', opensExitId: exit.id, answers: { en: [answer], es: [answer] }, prompt: a('prompt'), solved: a('solved'), wrong: a('wrong') };
    return { world, lockNodeId: last.id, code: answer };
  });
