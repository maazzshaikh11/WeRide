declare module '@env' {
  export const SOCKET_URL: string;
  export const ROUTING_URL: string;
  /** Go realtime gateway (native WebSocket), e.g. ws://10.0.2.2:8080 */
  export const WS_GATEWAY_URL: string;
  export const GOOGLE_MAPS_API_KEY: string;
  /** Ola Maps (Krutrim) API key — map tiles, routing provider auth */
  export const OLA_MAPS_API_KEY: string;
  /** 'true' in QA builds: turns the in-app dev ride simulator on (M1.6). */
  export const ENABLE_MAP_SIM: string;
  /** OpenWeatherMap key — the Ride tab weather card */
  export const WHETHER_API_KEY: string;
}
