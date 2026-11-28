export const DEBUG = import.meta.env.VITE_DEBUG === 'true';

export const log = (...args: unknown[]) => {
  if (DEBUG) {
    console.log(...args);
  }
};
