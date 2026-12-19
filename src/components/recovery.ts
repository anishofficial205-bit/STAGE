import { create } from 'zustand';

/**
 * Keeping the 3D view alive: `round` goes up each time the view is rebuilt after
 * the graphics card dropped it, and `light` draws at a lower sharpness once the
 * computer has struggled. Neither is saved.
 */
export const useRecovery = create<{ round: number; light: boolean }>(() => ({ round: 0, light: false }));
