// Typed access to the safe API the preload script exposes.
import type { Api } from '../shared/ipc.js';

export const api = (window as unknown as { api: Api }).api;
