import { create } from 'zustand';

/**
 * Presentation quality: the full picture (detailed seats, soft shadowing, glow,
 * filmic colour). On while Presentation is picked or a picture or video is being
 * made; Draft keeps the light, fast look for editing.
 *
 * Kept in its own small store (filled by <QualitySync /> in the viewport) so
 * stage templates can read it without importing the project store, which
 * imports the templates.
 */
export const useRich = create<{ rich: boolean }>(() => ({ rich: false }));

export const useRichLook = () => useRich((s) => s.rich);
