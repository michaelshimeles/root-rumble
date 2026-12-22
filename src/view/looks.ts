import type { Rng } from '../core/rng';
export const VEGGIES = ['radish', 'carrot', 'turnip', 'beet', 'onion', 'potato', 'daikon', 'pumpkin'] as const;
export type Veggie = (typeof VEGGIES)[number];
export const HATS = ['none', 'acorn', 'flowerpot', 'teacup', 'bandana', 'strawhat', 'mushroom', 'whisk'] as const;
export const FACES = ['happy', 'sleepy', 'fierce', 'derpy', 'wink', 'shades'] as const;
export const TOPS = ['leafy', 'curly', 'sprout', 'mohawk', 'flower', 'fern'] as const;
export interface Look { veggie: Veggie; hue: number /* 0..1 picks a cultivar, see VARIETIES */; hat: (typeof HATS)[number]; face: (typeof FACES)[number]; top: (typeof TOPS)[number] }
/** Colour variants are real-ish cultivars, six per veggie. hue 0..1 is split evenly between them. */
export const VARIETIES: Record<Veggie, readonly string[]> = {
  radish: ['Cherry Belle', 'French Breakfast', 'Easter Egg', 'Pink Beauty', 'Helios', 'Watermelon'],
  carrot: ['Garden Orange', 'Amber', 'Purple Haze', 'Lunar White', 'Atomic Red', 'Solar Yellow'],
  turnip: ['Purple Top', 'Magenta Top', 'Golden Ball', 'Scarlet Queen', 'Green Top', 'Lilac'],
  beet: ['Detroit Dark', 'Ruby', 'Golden', 'Candy Stripe', 'Plum', 'Blush White'],
  onion: ['Golden', 'Copper', 'Red Baron', 'Snowball', 'Shallot', 'Sweet Green'],
  potato: ['Russet', 'Yukon Gold', 'Red Bliss', 'Purple Majesty', 'Fingerling', 'Sweet Potato'],
  daikon: ['Green Shoulder', 'Cream', 'Violet', 'Minty', 'Pink Shoulder', 'Honey'],
  pumpkin: ['Jack', 'Amber', 'Ghost', 'Jarrahdale', 'Cinderella', 'Kabocha'],
};
export const varietyIndex = (hue: number) => Math.min(5, Math.max(0, Math.floor((hue || 0) * 6 + 1e-6)));
/** A hue value that lands in the middle of variety i. */
export const varietyHue = (i: number) => (i + 0.5) / 6;
export const defaultLook = (): Look => ({ veggie: 'radish', hue: 0, hat: 'none', face: 'happy', top: 'leafy' });
export const randomLook = (r: Rng): Look => ({ veggie: r.pick(VEGGIES), hue: r(), hat: r.chance(0.55) ? 'none' : r.pick(HATS), face: r.pick(FACES), top: r.pick(TOPS) });
export const BOT_NAMES = ['Sir Sprouts', 'Dirt Nap', 'Beetrix', 'Tater Todd', 'Rad Dish', 'Leek Week', 'Kale Mary', 'Turnip Turnup', 'Parsnip Pete', 'Onion Rung', 'Mulch Ado', 'Yam Jam', 'Root Canal', 'Chard Knock', 'Soil Mate', 'Plot Twist', 'Compost Malone', 'Swede Dreams', 'Ginger Snap', 'Hoe Down', 'Dig Dugless', 'Carrot Topper', 'Shallot Bot', 'Rutabaga Rick', 'Weed Whacker', 'Peat Moss', 'Bean Counter', 'Garlic Brad', 'Celery Cap', 'Radicchio Joe', 'Spud Light', 'Fennel Fumble'];
