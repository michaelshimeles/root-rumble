import { describe, expect, it } from 'vitest';
import { measure, type Scene } from '../src/ui/viewport';

const none = { top: 0, right: 0, bottom: 0, left: 0 };
const scene = (o: Partial<Scene> = {}): Scene => ({ width: 390, height: 844, view: { x: 0, y: 0, w: 390, h: 844 }, frame: null, outer: { w: 390, h: 844 }, notch: none, ...o });

describe('what a phone really shows', () => {
  it('uses the whole window when nothing covers it', () => { expect(measure(scene())).toEqual({ hidden: none, safe: none }); });
  it('stays out from under browser bars', () => { expect(measure(scene({ view: { x: 0, y: 56, w: 390, h: 700 } })).hidden).toEqual({ top: 56, right: 0, bottom: 88, left: 0 }); });
  it('ignores rounding', () => { expect(measure(scene({ view: { x: 0, y: 0.4, w: 390, h: 843.2 } })).hidden).toEqual(none); });
  it('keeps clear of the notch when the phone lies on its side', () => { expect(measure(scene({ width: 844, height: 390, view: { x: 0, y: 0, w: 844, h: 390 }, outer: { w: 844, h: 390 }, notch: { top: 0, right: 47, bottom: 21, left: 47 } })).safe).toEqual({ top: 0, right: 47, bottom: 21, left: 47 }); });
  it('does the same inside a frame that fills the page', () => { const s = scene({ frame: { x: 0, y: 0, w: 390, h: 844 }, view: { x: 0, y: 50, w: 390, h: 794 }, notch: { ...none, bottom: 34 } }); expect(measure(s)).toEqual({ hidden: { ...none, top: 50 }, safe: { ...none, bottom: 34 } }); });
  it('counts a notch only as far as it reaches into the frame', () => { expect(measure(scene({ height: 800, frame: { x: 0, y: 44, w: 390, h: 800 }, notch: { ...none, top: 47 } })).safe).toEqual({ ...none, top: 3 }); });
  it('does not count the same strip twice', () => { expect(measure(scene({ view: { x: 0, y: 60, w: 390, h: 784 }, notch: { ...none, top: 47 } }))).toEqual({ hidden: { ...none, top: 60 }, safe: none }); });
  it('copes with a frame that is drawn smaller for a moment', () => { expect(measure(scene({ frame: { x: 12, y: 25, w: 366, h: 794 } })).hidden).toEqual(none); });
});
