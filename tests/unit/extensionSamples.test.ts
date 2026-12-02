import { describe, expect, test } from "vitest";
import * as path from "path";
// The sample extensions (examples/extensions/) are plain JavaScript: their pure parts are tested here.
// @ts-expect-error -- a plain .js file of an example, no types
import { findOwned, libraryFiles, normalise } from "../../examples/extensions/library-dedupe/match.js";
// prettier-ignore
// @ts-expect-error -- a plain .js file of an example, no types
import { expandCommand, HANDLER_TIMEOUT_MS, quote, TIMEOUTS } from "../../examples/extensions/after-save-command/command.js";
import { MAX_HANDLER_TIMEOUT_MS } from "#base/appEvents";

describe("library-dedupe: matching the list against a library", () => {
    const tracks = [
        { id: "a", title: "Song (Remastered 2011)", artists: ["Beyoncé"], durationMs: 200_000 },
        { id: "b", title: "Other", artists: ["X"], isrc: "fr-t09-24-00049" },
        { id: "c", title: "Song", artists: ["Beyonce"], durationMs: 260_000 },
        { id: "d", title: "Unknown", artists: ["Nobody"] },
    ];
    const files = [
        { path: "/lib/song.flac", title: "Song", artists: ["Beyonce feat. Jay-Z"], durationMs: 201_500 },
        { path: "/lib/other.mp3", title: "Something else", artists: ["Y"], isrc: "FRT092400049" },
    ];

    test("by ISRC first, else by artist + title with durations within 3 s", () => {
        expect(findOwned(tracks, files)).toEqual([
            { trackId: "a", file: "/lib/song.flac", by: "name" },
            { trackId: "b", file: "/lib/other.mp3", by: "isrc" },
        ]);
    });

    test("without the duration check, a different length still matches by name", () => {
        expect(findOwned(tracks, files, { useDuration: false }).map((m: { trackId: string }) => m.trackId)).toEqual([
            "a",
            "b",
            "c",
        ]);
    });

    test("normalising drops accents, noise in brackets and featured artists", () => {
        expect(normalise("Beyoncé feat. Jay-Z")).toBe("beyonce");
        expect(normalise("Halo (Official Video)")).toBe("halo");
        expect(normalise("Rock & Roll")).toBe("rock and roll");
    });
});

describe("library-dedupe: the app's own downloads are not the library", () => {
    const root = path.resolve("/music");
    const at = (...parts: string[]) => ({ path: path.join(root, ...parts) });
    const files = [at("song.flac"), at("tmp", "dl.flac"), at("tmp-old", "kept.flac"), at("elsewhere", "dl2.flac")];
    const kept = (where: Record<string, unknown>) =>
        libraryFiles(files, { folder: root, tempDir: path.join(root, "tmp"), downloads: [], saved: [], ...where }).map(
            (f: { path: string }) => path.basename(f.path)
        );

    test("the temporary folder inside the library, and the files tracks list as downloads, are left out", () => {
        expect(kept({})).toEqual(["song.flac", "kept.flac", "dl2.flac"]);
        expect(kept({ downloads: [files[3].path] })).toEqual(["song.flac", "kept.flac"]);
    });

    test("a saved file stays, and so does everything when the temporary folder is the scanned one", () => {
        expect(kept({ downloads: [files[0].path], saved: [files[0].path] })).toContain("song.flac");
        expect(kept({ tempDir: root })).toHaveLength(4);
    });
});

describe("after-save-command: building the command line", () => {
    test("each placeholder becomes one quoted argument, whatever it holds", () => {
        expect(expandCommand("beet import -q {path}", { path: "/m/Don't Stop.flac" }, "linux")).toBe(
            `beet import -q '/m/Don'\\''t Stop.flac'`
        );
        expect(expandCommand("echo {title} {nope}", { title: 'Say "hi"' }, "win32")).toBe(`echo "Say ""hi""" {nope}`);
        expect(quote("$(rm -rf ~)", "linux")).toBe("'$(rm -rf ~)'");
    });
});

describe("after-save-command: its time limits fit the event bus", () => {
    test("the longest command limit ends before the handler's own limit, which the bus allows", () => {
        expect(HANDLER_TIMEOUT_MS).toBeLessThanOrEqual(MAX_HANDLER_TIMEOUT_MS);
        expect(Math.max(...(Object.values(TIMEOUTS) as number[]))).toBeLessThan(HANDLER_TIMEOUT_MS);
    });
});
