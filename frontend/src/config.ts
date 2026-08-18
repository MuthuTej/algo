/**
 * Default backend location, used on first launch and until you change it.
 *
 * The URL the app actually uses is stored on the device and edited in
 * **Settings → Backend**, so pointing the app at a new engine (new Render
 * service, an EC2 IP, a LAN address during dev) never requires a rebuild.
 * This constant only seeds a fresh install.
 */
export const DEFAULT_API_BASE_URL = 'https://algo-1-2hqh.onrender.com';
