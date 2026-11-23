/** Lets other parts of the screen (the quick bar) find a floor point on the plan while plan-first is on. */
export const planBridge: { toScreen: ((x: number, z: number) => { x: number; y: number }) | null } = { toScreen: null };
