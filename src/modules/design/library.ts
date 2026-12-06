/**
 * R50 task 2: the built-in font library. Ten open-licence (SIL OFL 1.1) families, each with Hebrew
 * and Latin glyphs or a Latin display face paired with a Hebrew font. The files are not in the
 * Worker bundle: they sit on the product site under /fonts/<family>/<weight>-<subset>.woff2 (with
 * /fonts/index.json), and the Ledger copies a family into its own R2 the first time it is picked.
 * This list mirrors that index, so the picker works offline and no render ever calls out.
 */

export type Subset = 'hebrew' | 'latin';

export interface LibraryFamily {
  id: string;
  name: string;
  category: 'sans' | 'serif' | 'display';
  /** False for a family that only serves as another family's Hebrew pair. */
  picker: boolean;
  weights: number[];
  hebrew: boolean;
  latin: boolean;
  /** The Hebrew font used for Hebrew text when this family has no Hebrew glyphs. */
  hebrewPair: string | null;
  licence: 'OFL-1.1';
  /** Weight to the subset files the site serves for it. */
  files: Record<string, Subset[]>;
}

export const UNICODE_RANGES: Record<Subset, string> = {
  hebrew: 'U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
};

export const FONT_LIBRARY: LibraryFamily[] = [
  { id: 'hanken-grotesk', name: 'Hanken Grotesk', category: 'sans', picker: true, weights: [300, 400, 700], hebrew: false, latin: true, hebrewPair: 'noto-sans-hebrew', licence: 'OFL-1.1', files: {'300': ['latin'], '400': ['latin'], '700': ['latin']} },
  { id: 'heebo', name: 'Heebo', category: 'sans', picker: true, weights: [300, 400, 700], hebrew: true, latin: true, hebrewPair: null, licence: 'OFL-1.1', files: {'300': ['hebrew', 'latin'], '400': ['hebrew', 'latin'], '700': ['hebrew', 'latin']} },
  { id: 'assistant', name: 'Assistant', category: 'sans', picker: true, weights: [300, 400, 700], hebrew: true, latin: true, hebrewPair: null, licence: 'OFL-1.1', files: {'300': ['hebrew', 'latin'], '400': ['hebrew', 'latin'], '700': ['hebrew', 'latin']} },
  { id: 'rubik', name: 'Rubik', category: 'sans', picker: true, weights: [300, 400, 700], hebrew: true, latin: true, hebrewPair: null, licence: 'OFL-1.1', files: {'300': ['hebrew', 'latin'], '400': ['hebrew', 'latin'], '700': ['hebrew', 'latin']} },
  { id: 'ibm-plex-sans-hebrew', name: 'IBM Plex Sans Hebrew', category: 'sans', picker: true, weights: [300, 400, 700], hebrew: true, latin: true, hebrewPair: null, licence: 'OFL-1.1', files: {'300': ['hebrew', 'latin'], '400': ['hebrew', 'latin'], '700': ['hebrew', 'latin']} },
  { id: 'alef', name: 'Alef', category: 'sans', picker: true, weights: [400, 700], hebrew: true, latin: true, hebrewPair: null, licence: 'OFL-1.1', files: {'400': ['hebrew', 'latin'], '700': ['hebrew', 'latin']} },
  { id: 'frank-ruhl-libre', name: 'Frank Ruhl Libre', category: 'serif', picker: true, weights: [300, 400, 700], hebrew: true, latin: true, hebrewPair: null, licence: 'OFL-1.1', files: {'300': ['hebrew', 'latin'], '400': ['hebrew', 'latin'], '700': ['hebrew', 'latin']} },
  { id: 'david-libre', name: 'David Libre', category: 'serif', picker: true, weights: [400, 700], hebrew: true, latin: true, hebrewPair: null, licence: 'OFL-1.1', files: {'400': ['hebrew', 'latin'], '700': ['hebrew', 'latin']} },
  { id: 'bodoni-moda', name: 'Bodoni Moda', category: 'display', picker: true, weights: [400, 700], hebrew: false, latin: true, hebrewPair: 'frank-ruhl-libre', licence: 'OFL-1.1', files: {'400': ['latin'], '700': ['latin']} },
  { id: 'playfair-display', name: 'Playfair Display', category: 'display', picker: true, weights: [400, 700], hebrew: false, latin: true, hebrewPair: 'frank-ruhl-libre', licence: 'OFL-1.1', files: {'400': ['latin'], '700': ['latin']} },
  { id: 'noto-sans-hebrew', name: 'Noto Sans Hebrew', category: 'sans', picker: false, weights: [300, 400, 700], hebrew: true, latin: true, hebrewPair: null, licence: 'OFL-1.1', files: {'300': ['hebrew', 'latin'], '400': ['hebrew', 'latin'], '700': ['hebrew', 'latin']} },
];

export function libraryFamily(id: string): LibraryFamily | null {
  return FONT_LIBRARY.find((f) => f.id === id) ?? null;
}

/** The default Hebrew font, bundled in the Worker (src/modules/pdf/fonts.ts), weights 400 and 700. */
export const DEFAULT_HEBREW = 'noto-sans-hebrew';
/** Faces the Worker bundles. They need no download. */
export const BUNDLED: Record<string, number[]> = { 'hanken-grotesk': [400, 700], 'noto-sans-hebrew': [400, 700] };
