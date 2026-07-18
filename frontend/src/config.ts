/**
 * Backend location.
 * - Local dev: your machine's LAN IP so a phone on the same WiFi can reach it.
 * - Production: your Render URL, e.g. https://algo-engine.onrender.com
 */
export const API_BASE_URL = 'http://192.168.1.100:4000';

/** Socket.IO connects to the same origin as the REST API. */
export const SOCKET_URL = API_BASE_URL;
