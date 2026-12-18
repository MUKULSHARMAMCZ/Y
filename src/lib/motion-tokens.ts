export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const EASE_IN_OUT = [0.65, 0, 0.35, 1] as const;
export const DURATION = { fast: 0.16, base: 0.24, slow: 0.4 } as const;
export const SPRING_SNAPPY = { type: 'spring', stiffness: 520, damping: 34, mass: 0.7 } as const;
export const SPRING_SOFT = { type: 'spring', stiffness: 260, damping: 30 } as const;
