// Every background is seen from the same spot: 8 units of screen height at z = 0, the camera DEPTH away.
export const FOV = 40;
export const DEPTH = 4 / Math.tan((FOV * Math.PI) / 360);
export const halfWidth = (aspect, z) => (4 * aspect * (DEPTH - z)) / DEPTH;
export const rnd = (a, b) => a + Math.random() * (b - a);
export const small = matchMedia('(pointer: coarse)').matches; // phones get fewer plants
