import { clamp, type Rng } from '../core/rng';
import { takes, type Ins } from './band';

/**
 * The songbook. Bars are split by "|" and hold 16 steps. Lead tokens are note:steps ("-" = rest).
 * Drum strings: X x o , = loud to ghost, digits = which pot. `hot` parts only sound as tension rises.
 */
type Drums = Partial<Record<Ins, string>>;
interface Section {
  ch: string; lead?: string; bass: string; drums: Drums; chop?: string; roll?: number; roll16?: number; hum?: number; harm?: boolean;
  /** intensity needed -> extra patterns */
  hot?: [number, Drums][]; hotRoll?: number; fills?: boolean;
}
/** t = transpose, by = who carries the tune on pass 0, 1, 2... (k kazoo, b banjo, m muted pluck, B banjo an octave up) */
interface Part { s: string; t?: number; by?: string[] }
export interface Song { bpm: number; swing8: number; swing16: number; push: number; gain: number; key: number; form: Part[]; loopFrom: number; parts: Record<string, Section> }
export interface Ev { s: number; i: Ins; n: number; v: number; d: number; hot: number; o: number }

const MENU: Song = {
  bpm: 104, swing8: 0.64, swing16: 0.5, push: 0.03, gain: 1.05, key: 0, loopFrom: 0,
  form: [{ s: 'A', by: ['k', 'b'] }, { s: 'A2', by: ['kb', 'k'] }, { s: 'B', by: ['k', 'kb'] }, { s: 'A2', by: ['b', 'kb'] }, { s: 'J', by: ['b'] }],
  parts: {
    A: {
      ch: 'C|E7|A7|A7|D7|G7|C F|C G7', bass: 'oom', roll: 0.34, chop: '....x.......x...', fills: true,
      lead: '-:2 g4:2 c5:4 e5:2 d5:2 c5:4 | b4:4 gs4:2 b4:2 e5:6 -:2 | -:2 e5:2 g5:4 e5:2 cs5:2 a4:4 | a4:2 cs5:2 e5:2 -:2 g4:4 -:4 | -:2 a4:2 d5:4 fs5:2 e5:2 d5:4 | b4:2 d5:2 f5:6 -:2 d5:4 | e5:4 c5:2 g4:2 a4:4 c5:4 | c5:6 -:10',
      drums: { stomp: 'x.......x.......', spoon: '....x..o....x.oo', seed: 'o.o.o.o.o.o.o.o.' }, hot: [[0.3, { clap: '....x.......x...' }]],
    },
    A2: {
      ch: 'C|E7|A7|Em A7|D7|G7|C A7|D7 C', bass: 'oom', roll: 0.36, chop: '....x..o....x..o', hum: 0.7, fills: true,
      lead: '-:2 g4:2 c5:2 e5:2 g5:4 e5:4 | gs5:4 e5:2 d5:2 b4:6 -:2 | -:2 a4:2 cs5:2 e5:2 g5:6 e5:2 | g5:2 e5:2 b4:4 cs5:4 e5:4 | fs5:6 e5:2 d5:2 c5:2 a4:4 | b4:2 d5:2 f5:4 e5:2 d5:2 b4:4 | c5:4 e5:4 cs5:2 e5:2 a5:4 | fs5:4 d5:2 b4:2 c5:4 -:4',
      drums: { stomp: 'x.....o.x.......', spoon: '....x..o....x.oo', seed: 'o.o.o.o.o.o.o.o.', board: '....o.......o...' }, hot: [[0.3, { clap: '....x.......x...' }]],
    },
    B: {
      ch: 'F|F#dim|C|A7|D7|D7|G7|G7', bass: 'walk', hum: 1, chop: '....o.......o...', roll: 0.3, harm: true,
      lead: 'a4:4 c5:4 f5:6 e5:2 | ds5:4 c5:4 a4:4 c5:4 | e5:6 d5:2 c5:4 g4:4 | cs5:4 e5:4 g5:8 | fs5:6 e5:2 d5:4 a4:4 | c5:4 a4:4 fs4:4 a4:4 | b4:4 d5:2 f5:4 d5:2 b4:4 | g4:4 -:4 g4:2 a4:2 b4:2 d5:2',
      drums: { stomp: 'x.......x.......', clap: '....o.......o...', seed: 'o.oo..o.o.oo..o.', pot: '..............1.' },
    },
    J: {
      ch: 'C|C|F|C|D7|G7|C A7|D7 G7', chop: '....x.......x...', fills: true,
      bass: 'c3:4 g2:2 a2:2 c3:2 e3:2 c3:4 | c3:4 -:4 g2:4 -:4 | f3:4 c3:2 d3:2 f3:2 a2:2 f2:4 | c3:4 -:4 g2:4 -:4 | d3:4 a2:2 c3:2 d3:2 fs3:2 d3:4 | g2:4 b2:2 d3:2 f3:4 d3:4 | e3:4 c3:4 cs3:4 a2:4 | d3:4 fs2:4 g2:4 -:4',
      lead: '-:16 | -:4 e5:2 g5:2 a5:2 g5:2 e5:4 | -:16 | -:4 g5:2 e5:2 d5:2 e5:2 c5:4 | -:16 | -:8 -:4 d5:2 f5:2 | e5:4 -:4 g5:2 e5:2 cs5:4 | d5:4 -:8 d5:2 b4:2',
      drums: { stomp: 'x...o...x...o...', spoon: '..o...o...o...oo', pot: '....1..2....0...', can: '........o.......' },
    },
  },
};

const RACE: Song = {
  bpm: 150, swing8: 0.5, swing16: 0.55, push: 0.08, gain: 1, key: 7, loopFrom: 0,
  form: [{ s: 'A', by: ['kb', 'b'] }, { s: 'A2', by: ['k', 'kb'] }, { s: 'B', by: ['k', 'kb'] }, { s: 'B2', by: ['kb', 'k'] }, { s: 'C', by: ['b'] }],
  parts: {
    A: {
      ch: 'G|G|C|G|G|Em|A7|D7', bass: 'oom', roll: 0.42, hotRoll: 0.55, chop: '....x.......x...', fills: true,
      lead: 'g4:2 b4:2 d5:2 g5:4 e5:2 d5:4 | -:2 d5:2 e5:2 d5:2 as4:2 b4:2 g4:4 | c5:2 e5:2 g5:2 a5:4 g5:2 e5:4 | -:2 d5:2 e5:2 d5:2 b4:4 d5:4 | g4:2 b4:2 d5:2 g5:4 e5:2 d5:4 | -:2 e5:2 g5:2 e5:2 d5:2 b4:2 a4:2 b4:2 | cs5:4 e5:2 a5:4 g5:2 e5:2 cs5:2 | d5:4 -:4 d5:2 d5:2 d5:4',
      drums: { stomp: 'X.......X.....o.', spoon: 'x.oox.oox.oox.oo', board: '....x.......x...' }, hot: [[0.25, { clap: '....x.......x...' }], [0.6, { stomp: '....x.......x...', can: 'x..x..x.x..x..x.' }]],
    },
    A2: {
      ch: 'G|G|C|A7|G|E7|A7 D7|G', bass: 'oom', roll: 0.42, hotRoll: 0.55, chop: '....x.......x..o', fills: true,
      lead: 'g4:2 b4:2 d5:2 g5:4 e5:2 d5:4 | -:2 d5:2 e5:2 g5:2 as5:2 b5:2 g5:4 | e5:2 c5:2 a4:2 c5:4 e5:2 g5:4 | -:2 g5:2 e5:2 cs5:2 a4:4 cs5:4 | b5:4 a5:2 g5:4 d5:2 b4:4 | gs4:2 b4:2 e5:2 gs5:4 e5:2 d5:4 | cs5:2 e5:2 a5:2 g5:2 fs5:2 d5:2 a4:2 c5:2 | b4:2 a4:2 g4:4 -:2 d5:2 g5:4',
      drums: { stomp: 'X.......X...o...', spoon: 'x.oox.oox.oox.oo', board: '....x.......x.x.', clap: '............x...' }, hot: [[0.25, { clap: '....x...........' }], [0.6, { stomp: '....x.......x...', can: 'x..x..x.x..x..x.' }]],
    },
    B: {
      ch: 'Em|Em|C|G|Em|Em|A7|D7', bass: 'walk', roll: 0.5, hotRoll: 0.5, hum: 0.9,
      lead: 'e5:6 g5:2 fs5:4 e5:4 | b4:12 -:4 | c5:6 e5:2 d5:4 c5:4 | b4:8 d5:8 | e5:6 g5:2 b5:4 a5:4 | g5:8 e5:4 -:4 | a5:6 g5:2 e5:4 cs5:4 | d5:4 fs5:4 a5:4 c6:4',
      drums: { stomp: 'X...o...X...o...', clap: '....X.......X...', spoon: '..x...x...x...x.', pot: '..........1..2..' }, hot: [[0.3, { board: '..o...o...o...o.' }], [0.6, { spoon: 'o..oo..oo..oo..o', can: 'x.......x.......' }]],
    },
    B2: {
      ch: 'C|Cm|G|E7|A7|D7|G|D7', bass: 'walk', roll: 0.5, hotRoll: 0.5, hum: 0.9, harm: true, fills: true,
      lead: 'c6:6 g5:2 e5:4 g5:4 | c6:6 g5:2 ds5:4 g5:4 | b5:6 g5:2 d5:4 b4:4 | d5:8 gs4:4 b4:4 | cs5:4 e5:4 g5:4 e5:4 | fs5:4 a4:4 c5:4 e5:4 | d5:8 -:2 d5:2 g5:2 d5:2 | fs5:4 -:12',
      drums: { stomp: 'X...o...X...o...', clap: '....X.......X...', spoon: '..x...x...x...x.', pot: '......0...2..1..' }, hot: [[0.3, { board: '..o...o...o...o.' }], [0.6, { spoon: 'o..oo..oo..oo..o', can: 'x.......x.......' }]],
    },
    C: {
      ch: 'G|G|F|C|G|G|C|D7', bass: 'drive', chop: '..x...x...x...x.', fills: true,
      lead: 'g4:1 a4:1 b4:2 d5:2 g5:2 d5:2 b4:2 as4:2 b4:2 | g4:2 d4:2 g4:1 a4:1 as4:1 b4:1 d5:2 b4:2 g4:4 | f4:1 g4:1 a4:2 c5:2 f5:2 c5:2 a4:2 gs4:2 a4:2 | c5:2 g4:2 c5:1 d5:1 ds5:1 e5:1 g5:2 e5:2 c5:4 | d5:1 e5:1 d5:2 b4:2 g4:2 b4:2 d5:2 e5:2 d5:2 | g5:2 f5:2 d5:2 f5:1 d5:1 as4:1 b4:1 g4:2 d4:2 g4:2 | e5:2 c5:2 g4:2 c5:2 e5:2 g5:2 e5:2 c5:2 | d5:2 a4:2 fs4:2 a4:2 d5:1 e5:1 fs5:1 a5:1 d5:4',
      drums: { stomp: 'X...X...X...X...', clap: '....x.......x.x.', board: 'x.xxx.xxx.xxx.xx' }, hot: [[0.3, { spoon: 'xoooxoooxoooxooo' }], [0.6, { can: '..x...x...x...x.' }]],
    },
  },
};

const SURVIVAL: Song = {
  bpm: 132, swing8: 0.58, swing16: 0.5, push: 0.07, gain: 1.2, key: 2, loopFrom: 0,
  form: [{ s: 'A', by: ['m', 'b'] }, { s: 'A2', by: ['mb', 'mk'] }, { s: 'B', by: ['k', 'kb'] }, { s: 'A', by: ['mB', 'mb'] }, { s: 'C', by: ['m', 'mB'] }, { s: 'B', by: ['kb', 'k'] }],
  parts: {
    A: {
      ch: 'Dm|Dm|A7|A7|Dm|Gm|Bb7|A7', bass: 'tip', chop: '......o.......o.', fills: true,
      lead: 'd4:2 -:2 f4:2 -:2 e4:2 f4:2 -:2 a4:2 | -:4 gs4:2 a4:2 -:4 f4:2 d4:2 | cs4:2 -:2 e4:2 -:2 g4:2 e4:2 -:2 as4:2 | -:4 a4:2 g4:2 -:2 e4:2 cs4:4 | d4:2 -:2 f4:2 -:2 a4:2 d5:2 -:2 cs5:2 | -:4 d5:2 as4:2 -:4 g4:2 as4:2 | as4:2 -:2 d5:2 -:2 f5:2 d5:2 -:2 gs4:2 | a4:4 -:12',
      drums: { stomp: 'x.........o.....', can: 'o.......o.......', seed: '..o...o...o...o.' }, hot: [[0.2, { spoon: 'o,o,o,o,o,o,o,o,' }], [0.45, { stomp: '........x.x.....', board: '....o.......o...' }], [0.7, { clap: '....x.......x...' }]],
    },
    A2: {
      ch: 'Dm|Dm|A7|A7|Dm|Gm|E7|A7', bass: 'tip', chop: '......o.......o.', hum: 0.6, fills: true,
      lead: 'd4:2 -:2 f4:2 -:2 e4:2 f4:2 -:2 a4:2 | d5:2 -:2 cs5:2 c5:2 -:2 a4:2 f4:4 | g4:2 -:2 e4:2 -:2 as4:2 a4:2 -:2 g4:2 | -:4 e4:2 g4:2 cs5:4 a4:4 | f5:2 -:2 d5:2 -:2 a4:2 f4:2 -:2 a4:2 | -:4 as4:2 d5:2 g5:4 d5:4 | gs5:2 -:2 e5:2 -:2 d5:2 b4:2 -:2 gs4:2 | a4:2 cs5:2 e5:4 -:8',
      drums: { stomp: 'x.........o.....', can: 'o.......o.......', seed: '..o...o...o...o.', spoon: '....o.......o..,' }, hot: [[0.2, { spoon: 'o,o,.,o,o,o,.,o,' }], [0.45, { stomp: '........x.x.....', board: '....o.......o...' }], [0.7, { clap: '....x.......x...' }]],
    },
    B: {
      ch: 'Gm|Dm|A7|Dm|Gm|Dm|E7|A7', bass: 'walk', roll: 0.34, hotRoll: 0.4, hum: 1, fills: true,
      lead: 'as4:6 a4:2 g4:4 d5:4 | a4:12 -:4 | g4:6 f4:2 e4:4 cs5:4 | d5:8 a4:4 f4:4 | as4:6 c5:2 d5:4 g5:4 | f5:8 d5:4 a4:4 | gs4:4 b4:4 d5:4 e5:4 | cs5:4 e5:4 a5:4 -:4',
      drums: { stomp: 'x.....x.x.......', spoon: 'o.,oo.,oo.,oo.,o', board: '....x.......x...' }, hot: [[0.3, { clap: '....x.......x...' }], [0.6, { stomp: '....x.....x.x...', can: '..x...x...x...x.' }]],
    },
    C: {
      ch: 'Dm|Dm|Ebdim|Dm|Dm|Dm|Ebdim|A7', fills: true,
      bass: 'd3:2 -:4 d3:2 a2:2 -:6 | d3:2 -:4 d3:2 f3:2 -:6 | ds3:2 -:4 ds3:2 a2:2 -:6 | d3:2 -:14 | d3:2 -:4 d3:2 a2:2 -:6 | d3:2 -:4 d3:2 f3:2 -:6 | ds3:2 -:4 ds3:2 a2:2 -:6 | a2:4 -:4 e2:4 g2:4',
      lead: '-:8 d4:1 -:1 d4:1 -:1 a3:2 -:2 | -:8 f4:1 -:1 f4:1 -:1 d4:2 -:2 | -:8 fs4:1 -:1 fs4:1 -:1 c4:2 -:2 | -:4 a4:2 gs4:2 g4:2 fs4:2 f4:4 | -:8 d5:1 -:1 d5:1 -:1 a4:2 -:2 | -:8 f5:1 -:1 f5:1 -:1 d5:2 -:2 | -:8 fs5:1 -:1 fs5:1 -:1 c5:2 -:2 | a4:1 as4:1 a4:1 gs4:1 a4:4 -:4 cs5:2 e5:2',
      drums: { stomp: 'x.....x.........', can: 'o...o...o...o...', pot: '............0.1.', seed: '..o...o...o...o.' }, hot: [[0.3, { spoon: 'o,,oo,,oo,,oo,,o' }], [0.6, { stomp: '........x.....x.', clap: '....x.......x...' }]],
    },
  },
};

const FINAL_A: Section = {
  ch: 'D|D|C|G|D|D|C G|A7', bass: 'drive', roll: 0.4, hotRoll: 0.55, chop: '..x...x...x...x.', fills: true,
  lead: 'd5:2 d5:2 a4:2 d5:4 e5:2 f5:2 fs5:2 | a5:4 fs5:2 d5:4 b4:2 a4:4 | c5:2 c5:2 g4:2 c5:4 d5:2 e5:4 | g5:4 d5:2 b4:4 d5:2 g5:4 | d5:2 d5:2 a4:2 d5:4 e5:2 f5:2 fs5:2 | a5:4 b5:2 a5:4 fs5:2 d5:4 | c6:4 g5:4 b5:4 g5:4 | a5:4 -:2 a5:2 a5:2 a5:2 cs5:2 e5:2',
  drums: { stomp: 'X...X...X...X...', clap: '....X.......X...', spoon: 'xooxxooxxooxxoox' }, hot: [[0.25, { board: '..x...x...x...x.' }], [0.55, { can: 'x..x..x.x..x..x.', stomp: '..............o.' }]],
};
const FINAL: Song = {
  bpm: 160, swing8: 0.5, swing16: 0.53, push: 0.06, gain: 0.95, key: 9, loopFrom: 0,
  form: [{ s: 'A', t: -5, by: ['kb', 'b'] }, { s: 'B', t: -5, by: ['k'] }, { s: 'A', t: -3, by: ['kb'] }, { s: 'B', t: -3, by: ['k', 'kb'] }, { s: 'A', t: -1, by: ['kB', 'kb'] }, { s: 'Z', t: -1, by: ['kb'] }, { s: 'K', t: -5, by: ['b'] }],
  parts: {
    A: FINAL_A,
    B: {
      ch: 'Bm|G|D|A|Bm|G|E7|A7 B7', bass: 'drive', roll: 0.5, hotRoll: 0.5, hum: 1, harm: true, fills: true,
      lead: 'fs5:8 d5:4 fs5:4 | b5:8 a5:4 g5:4 | a5:12 fs5:4 | e5:12 -:4 | fs5:6 e5:2 d5:4 fs5:4 | g5:6 a5:2 b5:8 | gs5:4 b5:4 d6:4 b5:4 | cs6:8 b5:4 a5:4',
      drums: { stomp: 'X...X...X...X...', clap: '....X.......X...', spoon: '..x...x...x...x.', board: 'o.ooo.ooo.ooo.oo' }, hot: [[0.25, { pot: '......1.....2.0.' }], [0.55, { can: 'x..x..x.x..x..x.' }]],
    },
    // last lap: big stop-time hits, then the tune one more time
    Z: {
      ch: 'G|D|G|A|Bm|G|A7|D', bass: 'drive', roll: 0.45, hotRoll: 0.5, hum: 1, harm: true, chop: '..x...x...x...x.', fills: true,
      lead: 'b5:6 g5:2 d5:4 g5:4 | a5:6 fs5:2 d5:8 | b5:6 g5:2 b5:4 d6:4 | cs6:12 -:4 | d6:6 b5:2 fs5:4 b5:4 | g5:4 b5:4 d6:4 b5:4 | cs6:4 a5:2 g5:2 e5:4 cs5:4 | d5:2 d5:2 a4:2 d5:4 -:6',
      drums: { stomp: 'X...X...X...X...', clap: '....X.......X.X.', spoon: 'xooxxooxxooxxoox', board: '..o...o...o...o.' }, hot: [[0.4, { can: 'x..x..x.x..x..x.' }]],
    },
    K: {
      ch: 'A7|A7|A7|A7', bass: 'a2:2 a2:2 a2:2 a2:2 a2:2 a2:2 a2:2 a2:2 | a2:2 a2:2 a2:2 a2:2 a2:2 a2:2 a2:2 a2:2 | a2:2 a2:2 a2:2 a2:2 b2:2 b2:2 b2:2 b2:2 | cs3:2 cs3:2 cs3:2 cs3:2 e3:2 e3:2 e3:4', fills: true,
      lead: 'a4:1 a4:1 a4:1 a4:1 cs5:2 a4:2 e5:2 cs5:2 g5:4 | -:16 | a4:1 a4:1 a4:1 a4:1 cs5:2 e5:2 g5:2 e5:2 a5:4 | a5:2 g5:2 e5:2 cs5:2 a4:2 b4:2 c5:2 cs5:2',
      drums: { stomp: 'X...X...X...X...', clap: 'x...X..x..x.X...', pot: '..0...1...2...3.' },
    },
  },
};

const VICTORY: Song = {
  bpm: 138, swing8: 0.57, swing16: 0.5, push: 0, gain: 1, key: 0, loopFrom: 1,
  form: [{ s: 'F', by: ['kb'] }, { s: 'A', by: ['k', 'kb', 'b'] }, { s: 'A2', by: ['kb', 'k'] }, { s: 'B', by: ['k', 'kb'] }, { s: 'A2', by: ['b', 'kb'] }],
  parts: {
    F: {
      ch: 'C|F|G|C', bass: 'drive', harm: true, hum: 1,
      lead: 'g4:2 c5:2 e5:2 g5:4 e5:2 g5:4 | a5:6 g5:2 f5:4 a5:4 | b5:2 b5:2 g5:2 b5:4 a5:2 b5:4 | c6:12 -:4',
      drums: { stomp: 'X.....X.X.......', clap: '....x.......x...', lid: 'x...............', board: '........xxxxxxxx', pot: '......0...1...2.' },
    },
    A: {
      ch: 'C|F|C|G|C|Am|D7|G7', bass: 'oom', roll: 0.4, chop: '....x.......x...', fills: true,
      lead: 'e5:2 g5:2 -:2 e5:2 g5:2 a5:2 g5:4 | f5:2 a5:2 -:2 f5:2 a5:2 c6:2 a5:4 | g5:2 e5:2 c5:2 e5:2 g5:4 e5:4 | d5:4 b4:2 d5:4 g4:2 b4:4 | e5:2 g5:2 -:2 e5:2 g5:2 a5:2 g5:4 | a5:2 c6:2 -:2 a5:2 e5:2 a5:2 c6:4 | a5:4 fs5:2 d5:4 fs5:2 a5:4 | g5:4 f5:2 d5:2 b4:4 -:4',
      drums: { stomp: 'X.......X.......', clap: '....X.......X...', spoon: 'x.o.x.oox.o.x.oo' },
    },
    A2: {
      ch: 'C|F|C|G|C|E7|F G|C', bass: 'oom', roll: 0.42, chop: '....x..o....x..o', harm: true, fills: true,
      lead: 'e5:2 g5:2 -:2 e5:2 g5:2 a5:2 g5:4 | f5:2 a5:2 -:2 f5:2 a5:2 c6:2 a5:4 | g5:4 c6:2 g5:4 e5:2 c5:4 | b4:2 d5:2 g5:4 -:2 d5:2 b4:4 | c5:2 e5:2 -:2 g5:2 c6:4 g5:4 | gs5:2 b5:2 -:2 gs5:2 e5:4 d5:4 | a5:4 f5:4 g5:4 b4:4 | c5:4 e5:2 g5:2 c6:4 -:4',
      drums: { stomp: 'X.....o.X.......', clap: '....X.......X.x.', spoon: 'x.o.x.oox.o.x.oo', can: '..o...o...o...o.' },
    },
    B: {
      ch: 'F|C|G|C|F|C E7|Am D7|G7', bass: 'walk', roll: 0.46, hum: 1, harm: true, fills: true,
      lead: 'c6:6 a5:2 f5:4 a5:4 | g5:8 e5:4 c5:4 | d5:6 e5:2 f5:4 d5:4 | e5:12 -:4 | a5:6 as5:2 c6:4 a5:4 | g5:4 e5:4 gs5:4 e5:4 | a5:4 e5:4 fs5:4 a5:4 | b5:4 g5:2 d5:2 g5:4 -:4',
      drums: { stomp: 'X.......X...o...', board: '....x.......x...', seed: 'o.ooo.ooo.ooo.oo', pot: '..........1...2.' },
    },
  },
};
export const SONGS = { menu: MENU, race: RACE, survival: SURVIVAL, final: FINAL, victory: VICTORY };

// ---------------------------------------------------------------- parsing
const PC: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }, VEL: Record<string, number> = { X: 1, x: 0.76, o: 0.5, ',': 0.27 };
const QUAL: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], '7': [0, 4, 7, 10], dim: [0, 3, 6, 9] };
interface Chord { root: number; pcs: number[] }
interface Tok { at: number; n: number | null; d: number }
const chordOf = (c: string): Chord => { const m = /^([A-G])([#b]?)(m|7|dim)?$/.exec(c); if (!m) throw new Error('bad chord ' + c); const root = (PC[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? 11 : 0)) % 12; return { root, pcs: QUAL[m[3] ?? ''].map((i) => (root + i) % 12) }; };
const lineOf = (src: string): Tok[][] => src.split('|').map((bar) => {
  let at = 0; const out = bar.trim().split(/\s+/).map((tok) => { const m = /^(?:([a-g])(s?)(\d)|-):(\d+)$/.exec(tok); if (!m) throw new Error('bad note ' + tok); const t = { at, n: m[1] ? PC[m[1]] + (m[2] ? 1 : 0) + 12 * (+m[3] + 1) : null, d: +m[4] }; at += t.d; return t; });
  if (at !== 16) throw new Error(`bar has ${at} steps: ${bar}`); return out;
});
interface Parsed { bars: number; ch: Chord[][]; lead: Tok[][] | null; bass: Tok[][] | null }
const parsed = new Map<Section, Parsed>();
export function parse(sec: Section): Parsed {
  let p = parsed.get(sec); if (p) return p;
  const ch = sec.ch.split('|').map((b) => b.trim().split(/\s+/).map(chordOf));
  p = { bars: ch.length, ch, lead: sec.lead ? lineOf(sec.lead) : null, bass: sec.bass.includes(':') ? lineOf(sec.bass) : null };
  for (const l of [p.lead, p.bass]) if (l && l.length !== p.bars) throw new Error(`${l.length} bars of notes over ${p.bars} of chords`);
  parsed.set(sec, p); return p;
}

// ---------------------------------------------------------------- playing it
/** Banjo rolls as string numbers, low to high. 3+3+2 accents give the gallop. */
const ROLLS = [[0, 2, 4, 1, 2, 4, 0, 3], [4, 2, 1, 4, 2, 1, 3, 1], [0, 2, 1, 4, 0, 2, 1, 4], [0, 3, 2, 4, 1, 3, 2, 4], [1, 3, 4, 0, 3, 4, 2, 3]];
const FILLS: Drums[] = [{ pot: '........0.1.2233' }, { clap: '........x.x.xxx.', stomp: '........x...x...' }, { board: '........oooxxxXX' }, { pot: '....3..2..1..0..' }, { can: '........x.xx.x.x', stomp: '............x.x.' }, { pot: '........3.3.1.0.', pan: '..............x.' }];
const fold = (n: number, lo: number, hi: number) => { while (n < lo) n += 12; while (n > hi) n -= 12; return n; };
const lowRoot = (pc: number) => fold(pc + 36, 40, 51);

/** One bar of music. rng adds the small differences between repeats. */
export function compose(song: Song, fi: number, bar: number, pass: number, rng: Rng): Ev[] {
  const part = song.form[fi], sec = song.parts[part.s], P = parse(sec), T = part.t ?? 0, chs = P.ch[bar], half = chs.length > 1 ? 8 : 16, evs: Ev[] = [];
  const at = (s: number) => chs[Math.min(chs.length - 1, Math.floor(s / half))], last = bar === P.bars - 1;
  const nf = last ? song.form[fi + 1] ?? song.form[song.loopFrom] : part, next = (parse(song.parts[nf.s]).ch[last ? 0 : bar + 1][0].root + (nf.t ?? 0) - T + 24) % 12;
  const add = (s: number, i: Ins, n: number, v: number, d = 1, hot = 0, o = 0) => { evs.push({ s, i, n, v: v * rng.range(0.9, 1.06), d, hot, o: o + rng() * 0.006 }); };
  const voicing = (c: Chord) => { const v: number[] = []; for (let n = 55; n <= 76 && v.length < 6; n++) if (c.pcs.includes((n + 120) % 12)) v.push(n); return v; };

  // drums, with a fill at the end of each half
  const filling = !!sec.fills && (last || (bar % 4 === 3 && rng.chance(0.35))), fill = filling ? rng.pick(FILLS) : null;
  const drum = (dr: Drums, hot: number, from = 0, to = 16) => {
    for (const k of Object.keys(dr) as Ins[]) {
      const pat = dr[k]!, off = pat.length > 16 && bar % 2 ? 16 : 0;
      for (let s = from; s < to; s++) {
        const c = pat[off + s]; if (c === '.' || c === undefined) continue;
        const digit = c >= '0' && c <= '9'; add(s, k, digit ? +c : rng.int(0, Math.max(0, takes(k) - 1)), digit ? 0.7 : VEL[c], 1, hot);
      }
    }
  };
  drum(sec.drums, 0, 0, fill ? 8 : 16);
  if (fill) { drum(fill, 0); if (sec.drums.stomp && !fill.stomp) drum({ stomp: sec.drums.stomp }, 0, 8); }
  for (const [k, dr] of sec.hot ?? []) drum(dr, k);
  if (bar === 0 && fi !== song.loopFrom && rng.chance(0.75)) add(0, 'lid', rng.int(0, 1), 0.6);
  if (bar === 4 && rng.chance(0.4)) add(0, 'pan', rng.int(0, 1), 0.55);

  // bass
  if (P.bass) { for (const t of P.bass[bar]) if (t.n !== null) add(t.at, 'jug', t.n + T, 0.95, t.d * 0.9); }
  else for (let h = 0; h < 16; h += half) {
    const c = at(h), r = lowRoot((c.root + T + 12) % 12), third = r + ((c.pcs[1] - c.root + 12) % 12), five = r + ((c.pcs[2] - c.root + 12) % 12), low5 = five - 12 >= 38 ? five - 12 : five;
    const nr = lowRoot(((h + half < 16 ? at(h + half).root : next) + T + 12) % 12), lead = nr === r ? low5 : nr + rng.pick(nr > r ? [-1, -2, -1] : [1, 2, 1]), J = (s: number, n: number, v: number, d: number) => add(h + s, 'jug', n, v, d);
    if (sec.bass === 'oom') { J(0, r, 1, 3.4); if (half === 8) J(4, low5, 0.8, 3); else { J(8, low5, 0.88, 3.4); if (nr !== r && rng.chance(0.7)) { J(12, rng.chance(0.5) ? third : r, 0.7, 2); J(14, lead, 0.75, 1.8); } else if (rng.chance(0.3)) J(14, third, 0.65, 1.6); } }
    else if (sec.bass === 'walk') { const q = half === 8 ? [r, lead] : rng.pick([[r, third, five, lead], [r, five, third, lead], [r, low5, r, lead]]); q.forEach((n, i) => J(i * 4, n, i ? 0.82 : 1, 3.2)); }
    else if (sec.bass === 'drive') { const pat = half === 8 ? [r, r, low5, lead] : [r, r, low5, r, r, rng.chance(0.4) ? third : r, low5, lead]; pat.forEach((n, i) => J(i * 2, n, i % 2 ? 0.66 : 0.95, 1.6)); }
    else { J(0, r, 1, 1.7); if (half === 16) { J(6, low5, 0.75, 1.3); J(8, r, 0.7, 1.2); if (rng.chance(0.6)) J(10, r + 1, 0.55, 1); J(14, lead, 0.8, 1.6); } else J(6, lead, 0.75, 1.5); }
  }

  // the tune
  const by = part.by?.[pass % part.by.length] ?? 'k', toks = P.lead?.[bar] ?? [], busy = new Set<number>(), B = by.includes('B'), banjo = B || by.includes('b');
  for (const t of toks) {
    if (t.n === null) { // somebody answers in the gaps
      if (t.d >= 4 && t.d < 16 && !filling && rng.chance(0.55)) {
        const s0 = t.at + (t.d >= 8 ? 4 : 0), v = voicing(at(s0)); if (rng.chance(0.5)) [0, 2, 3].forEach((s, i) => add(s0 + s, 'pot', (i + (rng.chance(0.5) ? 1 : 0)) & 3, 0.6)); else [0, 1, 2].forEach((i) => add(s0 + i, banjo ? 'mut' : 'ban', v[Math.min(v.length - 1, 2 + i)] + T, 0.6, 2));
      }
      continue;
    }
    const n = t.n + T; for (let s = t.at; s < t.at + t.d; s++) busy.add(s);
    if (by.includes('k')) { add(t.at, 'kaz', n, t.at % 8 === 0 ? 1 : 0.88, t.d - (t.d > 2 ? 0.5 : 0.25)); if (sec.harm && t.d >= 4) { const pcs = at(t.at).pcs; let h = n - 3; while (!pcs.includes((h - T + 120) % 12)) h--; add(t.at, 'kaz', h, 0.42, t.d - 0.6, 0, 0.012); } }
    if (by.includes('m')) add(t.at, 'mut', n, 1, t.d);
    if (banjo) {
      const m = B ? n + 12 : n, v = (by.includes('k') ? 0.68 : 0.95) * (B ? 0.8 : 1);
      if (rng.chance(0.13) && t.d >= 2) add(t.at, 'ban', m - 1, v * 0.5, 1, 0, -0.045);
      add(t.at, 'ban', m, v, t.d); for (let s = 2; s < t.d - 1; s += 2) if (t.d >= 6 || rng.chance(0.18)) add(t.at + s, 'ban', m, v * (0.62 - s * 0.018), 2);
    }
  }

  // backing: banjo roll, muted chop, humming farmhands
  if (sec.roll) {
    const pat = rng.pick(ROLLS), g = sec.roll * (banjo && !by.includes('k') ? 0.62 : 1);
    for (let e = 0; e < 8; e++) { const v = voicing(at(e * 2)), acc = e === 0 || e === 3 || e === 6 ? 1.15 : 0.85; add(e * 2, 'ban', v[Math.min(v.length - 1, pat[e])] + T, g * acc, 2); if (sec.hotRoll) add(e * 2 + 1, 'ban', v[v.length - 1 - (e & 1)] + T, sec.hotRoll * 0.55, 1, 0.5); }
  }
  if (sec.chop) for (let s = 0; s < 16; s++) { const c = sec.chop[s]; if (c === '.') continue; const v = voicing(at(s)); v.slice(1, 4).forEach((n, i) => add(s, 'mut', n + T, VEL[c] * 0.55, 1, 0, i * 0.008)); }
  if (sec.hum) for (let h = 0; h < 16; h += half) { const v = voicing(at(h)); [v[0], v[2]].forEach((n) => add(h, 'hum', n + T, sec.hum! * 0.8, half - 0.6)); }
  return evs.sort((a, b) => a.s - b.s);
}
/** Seconds for one 16th step at position s, with both swings applied. */
export const stepLen = (song: Song, s: number, bpm: number) => (60 / bpm) * ((s & 3) < 2 ? song.swing8 : 1 - song.swing8) * (s & 1 ? 1 - song.swing16 : song.swing16);
/** hot parts fade in over 0.2 of intensity rather than snapping on */
export const heat = (need: number, k: number) => (need === 0 ? 1 : clamp((k - need) / 0.2, 0, 1));
