/**
 * Client-side presence and account-card helpers.
 * Server authorization and online-announcement deduplication are separate.
 * @module presence-model
 */

/** Inactivity lease in milliseconds; must match the deployed presence RPC. */
export const IDLE_MS = 30000;

/**
 * A page is active only while visible, focused, and recently used.
 * @param {{visible: boolean, focused: boolean, lastInput: number, now: number}} state
 * @returns {boolean}
 */
export function isActive({ visible, focused, lastInput, now }) {
  return visible && focused && now - lastInput >= 0 && now - lastInput < IDLE_MS;
}

/**
 * Determine whether a visible presence snapshot still has an active lease.
 * Older snapshots without an expiry retain their reported online status.
 * @param {object|null} p - Received presence snapshot.
 * @param {number} now - Client timestamp in milliseconds.
 * @returns {boolean}
 */
export function presenceOnline(p, now = Date.now()) {
  if (!p?.visible || !p.online) return false;

  return Number.isFinite(p.expiresAtMs) ? now < p.expiresAtMs : true;
}

/**
 * Translate server timestamps into the client's clock domain so local lease
 * expiry and last-seen labels do not depend on identical wall clocks.
 * @param {object|null} p - Presence response from the server.
 * @param {number} now - Client receipt timestamp in milliseconds.
 * @returns {object} Snapshot with local expiry and last-seen timestamps.
 */
export function receivedPresence(p, now = Date.now()) {
  if (!p) return { visible: false };

  const server = Date.parse(p.serverNow);
  const expires = Date.parse(p.expiresAt);
  const last = Date.parse(p.lastSeen);

  return {
    ...p,
    expiresAtMs: Number.isFinite(server) && Number.isFinite(expires)
      ? now + expires - server
      : undefined,
    lastSeenMs: Number.isFinite(last)
      ? Number.isFinite(server) ? now + last - server : last
      : undefined,
  };
}

/**
 * Format a last-seen timestamp using the largest supported time unit.
 * @param {number|string} value - Milliseconds or a parseable date.
 * @param {number} now - Client timestamp in milliseconds.
 * @returns {string|null} Relative label, or null for invalid timestamps.
 */
export function relativeTime(value, now = Date.now()) {
  const at = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(at)) return null;

  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (!seconds) return "just now";

  const units = [
    [31536000, "yr", "yrs"],
    [2592000, "month", "months"],
    [86400, "day", "days"],
    [3600, "hr", "hrs"],
    [60, "minute", "minutes"],
    [1, "sec", "sec"],
  ];

  for (const [size, singular, plural] of units) {
    if (seconds >= size) {
      const n = Math.floor(seconds / size);
      return n + " " + (n === 1 ? singular : plural) + " ago";
    }
  }
}

/**
 * Apply existing defaults without replacing explicitly disabled preferences.
 * @param {object|null} profile
 * @returns {{discoverable: boolean, show_presence: boolean}}
 */
export function profilePreferences(profile) {
  return {
    discoverable: profile?.discoverable ?? true,
    show_presence: profile?.show_presence ?? true,
  };
}

/**
 * Build an account-scoped header snapshot. A cached avatar is reusable for
 * five minutes only when the owner and avatar identity are unchanged.
 * @param {object|null} user - Current authenticated user.
 * @param {object|null} profile - Optional current social profile.
 * @param {object|null} previous - Previously captured account card.
 * @returns {object|null} Header snapshot, or null when signed out.
 */
export function accountCard(user, profile, previous) {
  if (!user) return null;

  const same = previous?.owner === user.id;
  const name = profile?.display_name || (same ? previous.name : null)
    || user.user_metadata?.full_name || "Account";
  const freshAvatar = profile ? profile.avatar_url || "" : same ? previous.avatar || "" : "";
  const avatarKey = profile?.uploadedAvatar
    ? "upload:" + profile.public_id + ":" + profile.updated_at
    : profile ? freshAvatar : same ? previous.avatarKey : freshAvatar;

  const oldCapture = previous?.capturedAt || previous?.storedAt || 0;
  const reuse = same && previous.avatarKey === avatarKey && Date.now() - oldCapture < 300000;
  const avatar = reuse ? previous.avatar : freshAvatar;
  const capturedAt = same && previous.avatar === avatar
    ? previous.capturedAt || previous.storedAt
    : Date.now();

  return {
    owner: user.id,
    name,
    avatar,
    avatarKey: profile ? avatarKey : same ? previous.avatarKey : avatarKey,
    capturedAt,
    storedAt: Date.now(),
  };
}
