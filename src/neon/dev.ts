// What only development has: the F2 tuning panel, ?studio, F9 filming, Backspace's "clear effects" and the posing page.
// A release build (NEON_RELEASE=1 node tools/neon.ts build, the one that goes to patch) leaves them out; any other build has them.
declare const NEON_RELEASE: boolean;
export const DEV: boolean = !(typeof NEON_RELEASE !== "undefined" && NEON_RELEASE);
