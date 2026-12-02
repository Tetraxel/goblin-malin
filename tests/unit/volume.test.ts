import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { knobCell, VOLUME_TRACK_WIDTH, volumeAtCell } from "#components/VolumeMenu/volumeTrack";
import { SettingsStore } from "#settings/settingsStore";
import { getPlaybackVolume, getVolume, setVolumeLevel, stepVolume, subscribeToVolume, toggleMute } from "#utils/volume";

let dir: string;
let file: string;
let store: SettingsStore;

const stored = () => JSON.parse(fs.readFileSync(file, "utf-8")).general;

beforeAll(() => {
    vi.useFakeTimers();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "goblin-volume-"));
    file = path.join(dir, "settings.json");
    store = new SettingsStore(file);
    vi.spyOn(SettingsStore, "getInstance").mockReturnValue(store);
});

afterAll(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

// One volume for the whole app, so these steps build on each other.
describe("the app's volume", () => {
    test("is heard at once, and saved once the changes stop", () => {
        const heard: number[] = [];
        const unsubscribe = subscribeToVolume(() => heard.push(getPlaybackVolume()));
        expect(getVolume()).toEqual({ level: 50, muted: false });

        for (const level of [60, 70, 80]) setVolumeLevel(level);
        expect(heard).toEqual([60, 70, 80]);
        expect(fs.existsSync(file)).toBe(false);

        vi.advanceTimersByTime(500);
        expect(stored()).toEqual({ volume: 80 });
        unsubscribe();
    });

    test("stays between 0 and 100", () => {
        setVolumeLevel(140);
        stepVolume(1);
        expect(getVolume().level).toBe(100);
        setVolumeLevel(-3);
        stepVolume(-1);
        expect(getVolume().level).toBe(0);
    });

    test("mutes without losing the level, and moving it unmutes", () => {
        setVolumeLevel(40);
        toggleMute();
        expect(getPlaybackVolume()).toBe(0);
        expect(getVolume()).toEqual({ level: 40, muted: true });
        toggleMute();
        expect(getPlaybackVolume()).toBe(40);

        toggleMute();
        stepVolume(1);
        expect(getVolume()).toEqual({ level: 45, muted: false });
    });

    test("follows a change made through the settings", () => {
        vi.advanceTimersByTime(500);
        const listener = vi.fn();
        const unsubscribe = subscribeToVolume(listener);
        const settings = store.getAppSettings();
        store.writeAppSettings({ ...settings, general: { ...settings.general, volume: 10 } });
        expect(listener).toHaveBeenCalledTimes(1);
        expect(getPlaybackVolume()).toBe(10);
        unsubscribe();
    });
});

describe("the slider's track", () => {
    test("each cell is a step of 5 %, and the ends hold", () => {
        expect(volumeAtCell(0)).toBe(0);
        expect(volumeAtCell(1)).toBe(5);
        expect(volumeAtCell(VOLUME_TRACK_WIDTH - 1)).toBe(100);
        expect(volumeAtCell(-4)).toBe(0);
        expect(volumeAtCell(99)).toBe(100);
        expect(knobCell(50)).toBe(10);
        expect(knobCell(100)).toBe(VOLUME_TRACK_WIDTH - 1);
    });
});
