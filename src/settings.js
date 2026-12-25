// Settings live in chrome.storage.local: { enabled: boolean, paused: string[], strict: string[] }
export const DEFAULTS = { enabled: true, paused: [], strict: [] };

export const getSettings = () => chrome.storage.local.get(DEFAULTS);

// Boxes the user chose to hide: { host: [{ selector, label }] }
export const getHidden = async () => (await chrome.storage.local.get({ hidden: {} })).hidden;
export const siteName = (host) => host.replace(/^www\./, '');

export const matchesHost = (host, names) => {
  const set = names instanceof Set ? names : new Set(names);
  const parts = host.split('.');
  return parts.some((_, i) => set.has(parts.slice(i).join('.')));
};

// example.co.uk style names need three labels, example.com only two.
// popup-guard.js has its own copy because it cannot import modules.
export const siteOf = (host) => {
  const parts = host.split('.');
  const long = parts.length > 2 && parts.at(-1).length === 2 && parts.at(-2).length <= 3;
  return parts.slice(long ? -3 : -2).join('.');
};

export const hostOf = (url) => {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname : null;
  } catch { return null; }
};

export const isActive = (host, { enabled, paused }) => enabled && !!host && !matchesHost(host, paused);
