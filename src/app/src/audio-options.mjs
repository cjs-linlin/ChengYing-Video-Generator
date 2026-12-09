// Shared ascending choices; preserve the established fine control below 2x.
export const VOICE_SPEEDS = Object.freeze([.75,.8,.85,.9,.95,1,1.05,1.1,1.15,1.2,1.25,1.3,1.35,1.4,1.45,1.5,1.75,2,...Array.from({length:14},(_,i)=>i+3)]);
export const MUSIC_SPEEDS = Object.freeze([.5,.75,1,1.25,1.5,1.75,2,...Array.from({length:14},(_,i)=>i+3)]);
