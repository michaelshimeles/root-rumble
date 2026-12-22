import { renderNote, type Ins } from './band';
import { COMPOST, RECIPES, renderSfx, type Bank } from './sfx';
/** Renders notes and effects off the main thread so warming up a song never costs a frame. */
export type Job = { sr: number; note: [Ins, number] } | { sr: number; clip: [Bank | 'compost', number] };
export type Done = Job & { data: Float32Array<ArrayBuffer> };
export const work = (j: Job) => ('note' in j ? renderNote(j.sr, ...j.note) : renderSfx(j.sr, j.clip[0] === 'compost' ? COMPOST : RECIPES[j.clip[0]], j.clip[1]));
if (typeof window === 'undefined' && typeof self !== 'undefined' && typeof postMessage === 'function')
  self.onmessage = (e: MessageEvent<Job>) => { const data = work(e.data); (self as unknown as Worker).postMessage({ ...e.data, data }, [data.buffer]); };
