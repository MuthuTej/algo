import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_API_BASE_URL } from '../config';

/**
 * Runtime backend location.
 *
 * The URL lives on the device (AsyncStorage), not in the bundle, so moving
 * the engine — EC2 → Render, new IP, new domain — is a Settings edit rather
 * than an app rebuild. `config.ts` only supplies a first-run fallback.
 *
 * Subscribers (the axios client, the socket) are notified on every change
 * and immediately on subscribe, so module import order does not matter.
 */
const STORAGE_KEY = 'algo.backendUrl';

type Listener = (url: string) => void;

let current = '';
let loaded = false;
const listeners = new Set<Listener>();

/**
 * Turn what was typed into a usable origin:
 *   "  192.168.1.9:4000/ " → "http://192.168.1.9:4000"
 *   "algo-engine.onrender.com" → "https://algo-engine.onrender.com"
 * A bare IP or localhost gets http (LAN dev); a hostname gets https.
 */
export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let url = trimmed;
  if (!/^https?:\/\//i.test(url)) {
    const isLan = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(url) || /^localhost(:\d+)?$/i.test(url);
    url = `${isLan ? 'http' : 'https'}://${url}`;
  }
  return url.replace(/\/+$/, '');
}

/** http(s) + host, with an optional path prefix for reverse-proxy setups. */
export function isValidBaseUrl(url: string): boolean {
  return /^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(url);
}

export function getBaseUrl(): string {
  return current;
}

export function isBaseUrlConfigured(): boolean {
  return current !== '';
}

/** Read the stored URL. Must resolve before the first request or socket. */
export async function loadBaseUrl(): Promise<string> {
  if (loaded) return current;
  let stored: string | null = null;
  try {
    stored = await AsyncStorage.getItem(STORAGE_KEY);
  } catch {
    /* unreadable storage — fall back to the bundled default */
  }
  current = normalizeBaseUrl(stored ?? DEFAULT_API_BASE_URL);
  loaded = true;
  notify();
  return current;
}

/** Persist a new backend URL and push it to every subscriber. */
export async function setBaseUrl(raw: string): Promise<string> {
  const url = normalizeBaseUrl(raw);
  if (url && !isValidBaseUrl(url)) {
    throw new Error(`"${raw.trim()}" is not a valid http(s) URL`);
  }
  current = url;
  loaded = true;
  try {
    if (url) await AsyncStorage.setItem(STORAGE_KEY, url);
    else await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {
    /* keep the in-memory value even if the write fails */
  }
  notify();
  return url;
}

/** Subscribe to URL changes; fires immediately with the current value. */
export function subscribeBaseUrl(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const listener of listeners) listener(current);
}
