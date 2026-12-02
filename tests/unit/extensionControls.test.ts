import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { execFileSync } from "child_process";
import { Task } from "#base/task/task";
import { TaskOrchestrator } from "#base/task/orchestrator";
import { globalLogger } from "#base/logger/logger";
import { dialogBridge } from "#base/bridges/dialogBridge";
import { notificationScheduler } from "#base/notificationScheduler";
import type { CollectionExpansion } from "#base/urlParser";
// prettier-ignore
// @ts-expect-error -- a plain .js file of an example, no types
import { expandCommand, shellFor } from "../../examples/extensions/after-save-command/command.js";

/** What an extension (and `goblin-malin ext`) may do to the list and the disk without the user having asked. */

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "goblin-ext-controls-"));
process.env.GOBLIN_DATA_DIR = dataDir;

const orchestrator = TaskOrchestrator.getInstance();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

beforeAll(() => notificationScheduler.setSyncMode(true));
afterAll(() => notificationScheduler.setSyncMode(false));
afterEach(async () => {
    dialogBridge.setConfirmOpener(null);
    orchestrator.stopProcessing();
    await vi.waitFor(() => expect(orchestrator.isProcessing()).toBe(false));
    orchestrator.setTasks([]);
    orchestrator.setGlobalMaxConcurrent(3);
});

/** A task that runs until it is stopped, or `finish()` is called. Stopped, it is a candidate again, as a real one. */
class Held extends Task<{ state?: string; kind?: string; childTaskIds?: string[] }> {
    starts = 0;
    finish: () => void = () => {};
    private own?: AbortController;

    constructor(id: string, attributes: { kind?: string; childTaskIds?: string[] } = {}) {
        super({ id, logger: globalLogger, attributes: { state: "pending", ...attributes } });
    }

    override abortRun(): void {
        this.own?.abort();
    }

    override async start(signal?: AbortSignal): Promise<void> {
        this.starts++;
        this.own = new AbortController();
        const both = signal ? AbortSignal.any([signal, this.own.signal]) : this.own.signal;
        await new Promise<void>((resolve, reject) => {
            this.finish = resolve;
            both.addEventListener("abort", () => {
                this.updateAttributes({ state: "stopped" });
                reject(Object.assign(new Error("stopped"), { name: "AbortError" }));
            });
        });
        this.updateAttributes({ state: "finished" });
    }
}

const api = async () => (await import("#extensions/api/tasksApi")).createTasksApi("Test");

/** Answers every question with `choice`, and keeps what was asked. */
function answer(choice: number): string[] {
    const asked: string[] = [];
    dialogBridge.setConfirmOpener((dialog, resolve) => {
        asked.push(`${dialog.title}\n${dialog.message}`);
        resolve(choice);
    });
    return asked;
}

async function realTrack(id: string, state: string) {
    const { createTasksFromSnapshots } = await import("#flows/musicDownloadFlow/taskFactory");
    const [task] = createTasksFromSnapshots([
        {
            id,
            initialInput: "https://plat.test/track/1",
            status: {},
            prompt: null,
            attributes: {
                kind: "track",
                state,
                userInput: { type: "url", url: "https://plat.test/track/1" },
                metadataGroups: [],
                metadataOverride: {},
                downloadSources: [],
            },
        } as never,
    ]);
    return task as import("#flows/musicDownloadFlow/utils/downloadTask").DownloadTask;
}

describe("goblin.tasks: stop and join", () => {
    test("a queued task that is stopped is not started by the batch, and a running one is not restarted", async () => {
        orchestrator.setGlobalMaxConcurrent(1);
        const [a, b, c] = [new Held("a"), new Held("b"), new Held("c")];
        orchestrator.setTasks([a, b, c]);
        const done = orchestrator.processTasks();
        await sleep(5);

        await (await api()).stop(["a", "b"]);
        await sleep(20);
        expect([a.starts, b.starts, c.starts]).toEqual([1, 0, 1]);
        c.finish();
        await done;
        expect([a.starts, b.starts]).toEqual([1, 0]);
    });

    test("stopping an album stops its tracks too", async () => {
        const child = new Held("child");
        const album = new Held("album", { kind: "collection", childTaskIds: ["child"] });
        orchestrator.setTasks([album, child]);
        orchestrator.setGlobalMaxConcurrent(1);
        const done = orchestrator.processTasks();
        await (await api()).stop(["album"]);
        await done;
        expect(child.starts).toBe(0);
    });

    test("tasks join a running batch limited to other ids, and a stopped batch takes none", async () => {
        const [a, b] = [new Held("a"), new Held("b")];
        orchestrator.setTasks([a, b]);
        expect(orchestrator.join(["b"])).toBe(false);
        const only = new Set(["a"]);
        const done = orchestrator.processTasks(only);
        expect(orchestrator.join(["b"])).toBe(true);
        expect(b.starts).toBe(1);
        expect(only).toEqual(new Set(["a"]));
        a.finish();
        b.finish();
        await done;
    });
});

describe("goblin.tasks: nothing is thrown away unasked", () => {
    test("run asks before running a finished track again, and a no starts nothing", async () => {
        const track = await realTrack("task:done", "finished");
        orchestrator.setTasks([track]);
        const reset = vi.spyOn(track, "resetForRerun");
        const asked = answer(0);

        expect(await (await api()).run(["task:done"])).toContain("not allowed");
        expect(asked[0]).toContain('"Test"');
        expect(reset).not.toHaveBeenCalled();
        expect(track.getAttributes()?.state).toBe("finished");
    });

    test("removing an album removes its tracks with it, and says how many tasks go", async () => {
        const child = new Held("child");
        const album = new Held("album", { kind: "collection", childTaskIds: ["child"] });
        orchestrator.setTasks([album, child]);
        const asked = answer(1);

        expect(await (await api()).remove(["album"])).toEqual(["album", "child"]);
        expect(asked[0]).toContain("Remove 2 tasks?");
        expect(orchestrator.getTasks()).toEqual([]);
    });
});

async function album(id: string, expand: () => Promise<CollectionExpansion>) {
    const { metadataServiceRegistry } = await import("#flows/musicDownloadFlow/registries");
    const { MetadataService } = await import("#flows/musicDownloadFlow/metadataService");
    const { CollectionTask } = await import("#flows/musicDownloadFlow/utils/collectionTask");
    class Lister extends MetadataService {
        static parseUrl() {
            return null;
        }
        static expandCollection = expand;
        async searchTrack() {
            return [];
        }
        getTrackMetadata(): Promise<never> {
            return new Promise<never>(() => {});
        }
    }
    metadataServiceRegistry.register(`lister-${id}`, Lister as never);
    return new CollectionTask({
        id,
        logger: globalLogger,
        attributes: {
            kind: "collection",
            collectionKind: "album",
            state: "pending",
            userInput: { type: "url", url: "https://plat.test/album/1" },
            recognizedServiceKey: `lister-${id}`,
            childTaskIds: [],
            collapsed: false,
            toTag: false,
            toDownload: false,
        },
    });
}

describe("albums", () => {
    test("the tracks an album brings are announced as added", async () => {
        const task = await album("task:album", async () => ({
            kind: "album",
            name: "An album",
            trackUrls: ["https://plat.test/track/1", "https://plat.test/track/2"],
            totalCount: 2,
        }));
        orchestrator.setTasks([task]);
        const { musicEvents } = await import("#flows/musicDownloadFlow/appEvents");
        const heard: string[] = [];
        const off = musicEvents.on("tasks.added", ({ ids }) => void heard.push(...ids), { owner: "test" });
        await task.start();
        await musicEvents.drain();
        off();
        expect(heard).toEqual(task.getAttributes()?.childTaskIds);
        expect(heard).toHaveLength(2);
    });

    test("an album whose track list never comes can be stopped", async () => {
        const task = await album("task:silent", () => new Promise(() => {}));
        orchestrator.setTasks([task]);
        const run = task.start().catch((error: Error) => error.name);
        await sleep(5);
        await (await api()).stop(["task:silent"]);
        expect(await run).toBe("AbortError");
        expect(task.getAttributes()?.state).toBe("stopped");
        expect(task.isBusy()).toBe(false);
    });
});

describe("setOutput", () => {
    test("a folder or a name that cannot be used is refused, and nothing changes", async () => {
        const track = await realTrack("task:out", "finished");
        orchestrator.setTasks([track]);
        const editor = (await api()).edit("task:out");
        for (const bad of [{ fileName: "../../x" }, { fileName: "AC/DC" }, { fileName: ".." }, { dir: "relative" }]) {
            await expect(editor.setOutput(bad)).rejects.toMatchObject({ code: "invalid" });
        }
        await expect(editor.setOutput({ dir: dataDir, fileName: "a/b" })).rejects.toMatchObject({ code: "invalid" });
        expect(track.getAttributes()?.outputDirOverride).toBeUndefined();
        expect(track.getAttributes()?.outputFilenameOverride).toBeUndefined();

        await editor.setOutput({ dir: dataDir, fileName: "What?" });
        expect(track.getAttributes()?.outputDirOverride).toBe(path.normalize(dataDir));
        expect(track.getAttributes()?.outputFilenameOverride).toBe("What_.flac");
        await editor.setOutput({ dir: null, fileName: null });
        expect(track.getAttributes()?.outputDirOverride).toBeUndefined();
        expect(track.getAttributes()?.outputFilenameOverride).toBeUndefined();
    });
});

describe("goblin-malin ext", () => {
    const out = { log: () => {}, error: () => {} };

    test("new writes nothing into a folder that has one of its files", async () => {
        const { runExtCommand } = await import("#extensions/extCli");
        const project = fs.mkdtempSync(path.join(os.tmpdir(), "goblin-project-"));
        fs.writeFileSync(path.join(project, "package.json"), "mine");
        expect(await runExtCommand(["new", "my-ext", project], out, path.join(dataDir, "ext"))).toBe(1);
        expect(fs.readdirSync(project)).toEqual(["package.json"]);
        expect(fs.readFileSync(path.join(project, "package.json"), "utf-8")).toBe("mine");
    });

    test("add clones with spaces and shell characters in both paths", async () => {
        const { runExtCommand, scaffoldFiles } = await import("#extensions/extCli");
        const work = fs.mkdtempSync(path.join(os.tmpdir(), "goblin clone "));
        const source = path.join(work, "my repo & co.git");
        fs.mkdirSync(source);
        for (const [file, content] of Object.entries(scaffoldFiles("cloned"))) {
            // No devDependencies: `add` installs only real dependencies, and the test must stay offline.
            fs.writeFileSync(path.join(source, file), content);
        }
        const git = (...args: string[]) => execFileSync("git", args, { cwd: source, stdio: "ignore" });
        git("init");
        git("add", ".");
        git("-c", "user.name=t", "-c", "user.email=t@t.invalid", "-c", "commit.gpgsign=false", "commit", "-m", "x");
        const root = path.join(work, "extensions folder");

        expect(await runExtCommand(["add", source], out, root)).toBe(0);
        expect(fs.existsSync(path.join(root, "cloned", "index.js"))).toBe(true);
    });
});

describe("after-save-command: what the program receives", () => {
    const values = {
        path: path.join(os.tmpdir(), "Daft Punk - One More Time.flac"),
        title: 'Say "hi" & echo no > %PATH% %CMDCMDLINE:~-1% | ^ !x!',
        album: "ends with a backslash\\",
        artist: 'a \\"b',
    };

    test("each placeholder reaches it as one argument, exactly", async () => {
        const { spawnForExtension } = await import("#extensions/api/processApi");
        const script = path.join(dataDir, "argv.cjs");
        fs.writeFileSync(script, "process.stdout.write(JSON.stringify(process.argv.slice(2)));");
        const node = process.platform === "win32" ? `"${process.execPath}"` : `'${process.execPath}'`;
        const line = expandCommand(`${node} {script} {path} {title} {album} {artist}`, { script, ...values });
        const { command, args, options } = shellFor(line);

        const result = await spawnForExtension(command, args, options);

        expect(result.stderr).toBe("");
        expect(JSON.parse(result.stdout)).toEqual([values.path, values.title, values.album, values.artist]);
    });
});

describe("goblin.spawn: a time limit ends what the program started too", () => {
    // Windows ends the tree through taskkill; this is the process-group path of macOS and Linux.
    test.skipIf(process.platform === "win32")("a grandchild does not outlive the limit", async () => {
        const { spawnForExtension } = await import("#extensions/api/processApi");
        const started = Date.now();
        const result = await spawnForExtension("/bin/sh", ["-c", "sleep 30 && echo done"], { timeoutMs: 200 });
        expect(Date.now() - started).toBeLessThan(5_000);
        expect(result.stdout).toBe("");
    });

    test.skipIf(process.platform === "win32")(
        "one that ignores the request is forced to end",
        async () => {
            const { spawnForExtension } = await import("#extensions/api/processApi");
            const result = await spawnForExtension("/bin/sh", ["-c", "trap '' TERM; sleep 30; echo done"], {
                timeoutMs: 200,
            });
            expect(result.signal).toBe("SIGKILL");
        },
        10_000
    );
});
