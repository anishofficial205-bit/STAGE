import { create } from 'zustand';

/**
 * The realistic look: detailed seats and figures, soft shadowing, glow, filmic
 * colour. It is on while you build unless you switch to the fast look in
 * Settings (remembered on this computer), and always on while a picture or
 * video is made or Presentation lighting is picked.
 *
 * `rich` is kept in its own small store (filled by <QualitySync /> in the
 * viewport) so stage templates can read it without importing the project store,
 * which imports the templates.
 */
const KEY = 'stage-builder:look';
const initialLook = (): 'real' | 'fast' => {
  try {
    return localStorage.getItem(KEY) === 'fast' ? 'fast' : 'real';
  } catch {
    return 'real';
  }
};

export const useRich = create<{ rich: boolean; look: 'real' | 'fast'; setLook: (look: 'real' | 'fast') => void }>((set) => ({
  rich: false,
  look: initialLook(),
  setLook: (look) => {
    try {
      localStorage.setItem(KEY, look);
    } catch {
      /* not remembered */
    }
    set({ look });
  },
}));

export const useRichLook = () => useRich((s) => s.rich);
