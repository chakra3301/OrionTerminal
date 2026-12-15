// A release build must never import the DAW, even if a local opt-in is set.
export const developmentDaw = import.meta.env.DEV && import.meta.env.VITE_ORION_DAW === "1";
