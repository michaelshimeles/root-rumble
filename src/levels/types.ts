import type { Level } from '../kit/level';
export type LevelKind =
  | 'race'      // reach the finish; first `quota` are safe
  | 'survival'  // stay above killY; ends when only `quota` remain or time is up
  | 'points';   // highest score when time is up
export type ThemeId = 'garden' | 'kitchen' | 'windmill' | 'pond' | 'breakfast' | 'salad' | 'patch' | 'sunny' | 'soup' | 'beanstalk';
export interface LevelDef {
  id: string;
  name: string;
  tagline: string;      // shown on the reveal card, max ~60 chars
  hint: string;         // one line, how to win
  kind: LevelKind;
  /** may be used as the last round, with exactly one winner */
  final?: boolean;
  duration: number;     // seconds
  theme: ThemeId;
  build(b: Level): void;
}
