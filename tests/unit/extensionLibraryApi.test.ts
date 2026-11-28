import { expect, test } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { listAudioFiles, scanAudioFolder } from "#extensions/api/filesApi";

/** What an extension needs to recognise a track it already has: the MusicBrainz ids of a view, and a cheap listing. */

function snapshot(id: string, extra: Record<string, unknown>) {
    return {
        id,
        initialInput: "https://plat.test/track/1",
        status: {},
        prompt: null,
        attributes: {
            kind: "track",
            state: "finished",
            userInput: { type: "url", url: "https://plat.test/track/1" },
            metadataGroups: [],
            metadataOverride: {},
            downloadSources: [],
            ...extra,
        },
    } as never;
}

async function viewOf(extra: Record<string, unknown>) {
    const { createTasksFromSnapshots } = await import("#flows/musicDownloadFlow/taskFactory");
    const { trackView } = await import("#flows/musicDownloadFlow/publicViews");
    return trackView(createTasksFromSnapshots([snapshot("task:mb", extra)])[0]);
}

const identity = {
    verdict: "recordingOnly",
    decidedBy: "auto",
    checkedAt: "2026-01-01T00:00:00.000Z",
    recordingId: "rec-1",
    artists: [],
    candidates: [],
    checks: [],
    evidence: [],
};

test("a track view carries the MusicBrainz ids of the verdict, and what the discovery services found", async () => {
    const view = await viewOf({
        musicBrainzIdentity: identity,
        discoveryAnchors: {
            musicBrainz: { state: "found", id: "rec-2", url: "https://musicbrainz.org/recording/rec-2" },
            songlink: { state: "notFound" },
        },
    });
    expect(view.musicBrainz).toEqual({ recording: "rec-1" });
    expect(view.discoveries).toEqual({
        musicBrainz: { id: "rec-2", url: "https://musicbrainz.org/recording/rec-2" },
    });
});

test("a verdict made from other metadata gives no ids", async () => {
    const view = await viewOf({ musicBrainzIdentity: { ...identity, inputKey: "what the sources were" } });
    expect(view.musicBrainz).toBeUndefined();
    expect(view.discoveries).toEqual({});
});

test("listAudio gives the size and date of each audio file, as scanAudio finds them, reading none", async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "goblin-list-"));
    try {
        fs.mkdirSync(path.join(folder, "Artist"));
        fs.mkdirSync(path.join(folder, ".hidden"));
        fs.writeFileSync(path.join(folder, "Artist", "a.flac"), "not really a flac");
        fs.writeFileSync(path.join(folder, "b.MP3"), "xx");
        fs.writeFileSync(path.join(folder, "cover.jpg"), "x");
        fs.writeFileSync(path.join(folder, ".hidden", "c.flac"), "x");

        const entries = await listAudioFiles(folder);
        expect(entries.map((e) => [path.relative(folder, e.path), e.sizeBytes])).toEqual([
            [path.join("Artist", "a.flac"), 17],
            ["b.MP3", 2],
        ]);
        expect(entries[0].modifiedAt).toBeGreaterThan(0);
        const scanned = await scanAudioFolder(folder, { readTags: false });
        expect(scanned.map((f) => f.path)).toEqual(entries.map((e) => e.path));

        expect(await listAudioFiles(path.join(folder, "missing"))).toEqual([]);
        await expect(listAudioFiles(folder, { signal: AbortSignal.abort() })).rejects.toThrow("stopped");
    } finally {
        fs.rmSync(folder, { recursive: true, force: true });
    }
});
