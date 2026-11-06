/**
 * Build-time switch for the in-app dev ride simulator (M1.6 / spec section 7).
 * Set ENABLE_MAP_SIM=true in app/.env for a QA build; absent = off.
 */
import { ENABLE_MAP_SIM } from '@env';
import { flag } from './mapFlags';

export const MAP_SIM_BUILD = (ENABLE_MAP_SIM ?? '').trim().toLowerCase() === 'true';
export const MAP_SIM_ENABLED = MAP_SIM_BUILD && flag('sim.enabled');
