/**
 * The app's one volume, set from the toolbar's volume button: every player (the preview of a file, the stem mixer, the intro
 * soundtrack) plays at it. Players follow it with `subscribeToVolume`; this module knows none of them.
 *
 * A change is heard at once but written to `settings.json` only when the changes stop: a drag of the slider changes the
 * level many times, and every save writes the file and refreshes the whole app.
 */
import { SettingsStore } from "#settings/settingsStore";
import { DEFAULT_APP_SETTINGS } from "#settings/appSettings";

export type Volume = {
    /** 0–100. Kept while muted, so unmuting goes back to it. */
    level: number;
    muted: boolean;
};

/** One key press or wheel notch. */
export const VOLUME_STEP = 5;

const SAVE_DELAY_MS = 500;

function clampLevel(level: number): number {
    if (!Number.isFinite(level)) return DEFAULT_APP_SETTINGS.general.volume;
    return Math.round(Math.min(100, Math.max(0, level)));
}

/** A change that is not on disk yet. */
let pending: Volume | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** Always the same object while nothing changes (what `useSyncExternalStore` needs). */
let snapshot: Volume | undefined;
let wired = false;
let flushesOnExit = false;
const listeners = new Set<() => void>();

function stored(): Volume {
    const { volume, volumeMuted } = SettingsStore.getInstance().getAppSettings().general;
    return { level: clampLevel(volume), muted: volumeMuted === true };
}

export function getVolume(): Volume {
    const next = pending ?? stored();
    if (!snapshot || snapshot.level !== next.level || snapshot.muted !== next.muted) snapshot = next;
    return snapshot;
}

/** What a player is set to: the level, or 0 while muted. */
export function getPlaybackVolume(): number {
    const { level, muted } = getVolume();
    return muted ? 0 : level;
}

function notify(): void {
    for (const listener of [...listeners]) listener();
}

export function subscribeToVolume(listener: () => void): () => void {
    if (!wired) {
        wired = true;
        // The settings can change the volume too (a save of an older copy of them): the players must follow.
        SettingsStore.getInstance().onSettingsChanged(() => {
            const before = snapshot;
            if (getVolume() !== before) notify();
        });
    }
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** Writes a change that is still waiting. Safe to call at any time. */
export function flushVolume(): void {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (!pending) return;
    const { level, muted } = pending;
    pending = undefined;
    const store = SettingsStore.getInstance();
    const settings = store.getAppSettings();
    store.writeAppSettings({ ...settings, general: { ...settings.general, volume: level, volumeMuted: muted } });
}

function change(next: Volume): void {
    const current = getVolume();
    if (next.level === current.level && next.muted === current.muted) return;
    pending = next;
    // Quitting before the delay is over must not lose the change.
    if (!flushesOnExit) {
        flushesOnExit = true;
        process.once("exit", flushVolume);
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushVolume, SAVE_DELAY_MS);
    notify();
}

/** Sets the level, which also unmutes: someone moving the volume wants to hear it. */
export function setVolumeLevel(level: number): void {
    change({ level: clampLevel(level), muted: false });
}

/** One step louder (`1`) or quieter (`-1`). */
export function stepVolume(direction: 1 | -1): void {
    setVolumeLevel(getVolume().level + direction * VOLUME_STEP);
}

export function toggleMute(): void {
    const { level, muted } = getVolume();
    change({ level, muted: !muted });
}
