import { Task } from "#base/task/task";
import { TaskScoped } from "#base/task/taskContext";
import { TaskOrchestrator } from "#base/task/orchestrator";
import { type Logger } from "#base/logger/logger";
import { type StatusAttributes, StatusType } from "#base/task/task-status";
import { CollectionAccessError } from "#base/collectionAccessError";
import { collectionHintBridge } from "#base/bridges/collectionHintBridge";
import { SettingsStore } from "#settings/settingsStore";
import { SafeAction } from "#utils/decorators";
import { throwIfAborted, untilAborted } from "#utils/errors";
import { type CollectionDownloadTask } from "../types";
import { metadataServiceRegistry } from "../registries";
import { getMusicSettings } from "../settings";
import { metadataLimiter } from "./stageLimiters";
import { buildTrackTask } from "./buildTrackTask";
import { taskIdFromUrl } from "./taskId";
import { emitTasksAdded } from "../appEvents";

// Tasks already warned this launch, so a live-refreshing playlist doesn't re-open the dialog every tick.
const hintShownFor = new Set<string>();

/**
 * Parent task for an album/playlist URL. Doesn't fetch track metadata itself —
 * start()/refetch() resolve the recognizing service's expandCollection() and spawn
 * real DownloadTask children (tagged parentTaskId) into the same flat orchestrator
 * queue. Newly-discovered children are immediately queued to run (respecting their
 * inherited toTag/toDownload flags) — auto-imported tracks shouldn't sit idle.
 */
export class CollectionTask extends Task<CollectionDownloadTask> {
    // Own in-flight guard — manual per-task actions call start()/restart()/refetch()
    // directly (not through the orchestrator's pump), so `this.running` isn't a
    // reliable "already fetching" signal here. Used to make the live-refresh
    // scheduler's tick a safe no-op against a concurrent manual fetch.
    private fetching = false;
    // One per fetch going on, so that "Stop" reaches it however it was started (see {@link abortRun}).
    private ownRuns = new Set<AbortController>();

    constructor({
        id,
        initialInput,
        attributes,
        logger,
        initialStatus,
    }: {
        id: string;
        initialInput?: string;
        attributes?: CollectionDownloadTask;
        logger: Logger;
        initialStatus?: StatusAttributes;
    }) {
        super({ id, initialInput, attributes, logger, initialStatus });
        // A group has nothing to run. Marked finished here, not by whoever makes it, so one loaded from a session or
        // restored from the archive is not a "Run all" candidate either (`finishedAt` is not saved).
        if (attributes?.collectionKind === "group") this.finishedAt = new Date();
    }

    public override isBusy(): boolean {
        return super.isBusy() || this.fetching || this.getAttributes()?.state === "running";
    }

    /** Only a collection that was never fetched, or was stopped, is run: the state is saved, `finishedAt` is not. */
    public override isRunnable(): boolean {
        const state = this.getAttributes()?.state;
        return super.isRunnable() && (state === "pending" || state === "stopped");
    }

    public override abortRun(): void {
        for (const run of [...this.ownRuns]) run.abort();
    }

    /** A fetch whose signal aborts when `external` does, or when {@link abortRun} is called. */
    private async fetchStoppable(external?: AbortSignal): Promise<void> {
        const own = new AbortController();
        this.ownRuns.add(own);
        try {
            const signal = external ? AbortSignal.any([external, own.signal]) : own.signal;
            throwIfAborted(signal);
            await this.fetchAndSpawn(signal);
        } finally {
            this.ownRuns.delete(own);
        }
    }

    public override getLogLabel(): string | undefined {
        const attrs = this.getAttributes();
        return attrs?.name ?? attrs?.userInput.url ?? this.getInitialInput();
    }

    public isFetching(): boolean {
        return this.fetching;
    }

    /** Made by the user (Ctrl+G): no link, nothing to fetch. Its tracks are the ones tagged with its id. */
    public isGroup(): boolean {
        return this.getAttributes()?.collectionKind === "group";
    }

    /**
     * Renames a group. Whitespace is collapsed and an empty name is refused (the old one stays): a group with no name
     * would be a blank row. An album's or playlist's name is the platform's, so those are not renamed.
     * Returns whether the name changed.
     */
    rename(name: string): boolean {
        const attrs = this.getAttributes();
        if (!attrs || !this.isGroup()) return false;
        const clean = name.replace(/\s+/g, " ").trim();
        if (!clean || clean === attrs.name) return false;
        this.updateAttributes({ name: clean });
        return true;
    }

    /** Sets which tracks a group holds (its count and status follow). A no-op when nothing changed. */
    setMembers(ids: string[]): void {
        const attrs = this.getAttributes();
        if (!attrs || !this.isGroup()) return;
        const same = attrs.childTaskIds.length === ids.length && attrs.childTaskIds.every((id, i) => id === ids[i]);
        if (same && attrs.totalCount === ids.length) return;
        this.updateAttributes({ childTaskIds: ids, totalCount: ids.length });
        this.status.set({ type: StatusType.Success, message: this.summaryMessage() });
    }

    @TaskScoped()
    @SafeAction("Start collection task")
    async start(signal?: AbortSignal): Promise<void> {
        const state = this.getAttributes()?.state;
        if (this.isGroup()) {
            // Nothing to fetch: "starting" a group (a batch that includes it) only settles it.
            this.updateAttributes({ state: "finished", error: undefined });
            this.status.set({ type: StatusType.Success, message: this.summaryMessage() });
            return;
        }
        if (state !== "pending" && state !== "stopped") {
            this.logger.info(`Skipping because collection already processed ${this.getInitialInput()}`);
            return;
        }
        if (this.fetching) return;

        this.updateAttributes({ state: "running", error: undefined });

        try {
            await this.fetchStoppable(signal);
            this.updateAttributes({ state: "finished" });
            this.status.set({ type: StatusType.Success, message: this.summaryMessage() });
        } catch (error) {
            if ((error as Error).name === "AbortError") {
                this.updateAttributes({ state: "stopped" });
                this.status.set({ type: StatusType.Skipped, message: "Stopped" });
                throw error;
            }
            const message = error instanceof Error ? error.message : String(error);
            this.updateAttributes({ state: "failed", error: message });
            this.status.set({ type: StatusType.Error, message: "Failed to fetch track list" });
            this.showAccessHint(error);
            throw error;
        }
    }

    @TaskScoped()
    @SafeAction("Restart collection task")
    async restart(): Promise<void> {
        // A group's tracks are the user's own: tearing them down would delete what the user put together.
        if (this.isGroup()) return;
        const attrs = this.getAttributes();
        const orchestrator = TaskOrchestrator.getInstance();
        // A track still being worked on would keep running detached from the list: never tear one down.
        const busy = (attrs?.childTaskIds ?? []).filter((id) => orchestrator.getTask(id)?.isBusy()).length;
        if (busy > 0) {
            this.logger.warn(`Not restarted: ${busy} of its tracks ${busy === 1 ? "is" : "are"} still running`);
            return;
        }
        if (attrs?.childTaskIds.length) {
            orchestrator.removeTasks(attrs.childTaskIds);
        }
        this.updateAttributes({
            state: "pending",
            childTaskIds: [],
            name: undefined,
            ownerName: undefined,
            totalCount: undefined,
            truncated: undefined,
            alreadyQueued: undefined,
            unavailable: undefined,
            error: undefined,
        });
        this.status.clear();
        await this.start();
    }

    /** Idempotent re-list: adds newly-discovered tracks, leaves existing children untouched. */
    @TaskScoped()
    @SafeAction("Refetch collection task")
    async refetch(signal?: AbortSignal): Promise<void> {
        if (this.fetching || this.isGroup()) return;
        try {
            await this.fetchStoppable(signal);
            this.updateAttributes({ state: "finished", error: undefined });
            this.status.set({ type: StatusType.Success, message: this.summaryMessage() });
        } catch (error) {
            // Stopped on purpose: not a failed attempt, and nothing to report.
            if ((error as Error).name === "AbortError") {
                this.status.set({ type: StatusType.Skipped, message: "Stopped" });
                return;
            }
            const message = error instanceof Error ? error.message : String(error);
            const live = this.getAttributes()?.live;
            // Record the failed attempt so the live-refresh scheduler backs off instead of retrying every tick.
            this.updateAttributes({
                error: message,
                live: live ? { ...live, lastAttemptAt: new Date(), failures: (live.failures ?? 0) + 1 } : live,
            });
            this.status.set({ type: StatusType.Error, message: "Refetch failed" });
            this.showAccessHint(error);
            throw error;
        }
    }

    /** Explain a CollectionAccessError in a dialog — once per task per launch, unless muted in settings. */
    private showAccessHint(error: unknown): void {
        if (!(error instanceof CollectionAccessError)) return;
        if (!getMusicSettings().collections.showAccessHints || hintShownFor.has(this.getId())) return;
        hintShownFor.add(this.getId());
        collectionHintBridge.request({
            label: this.getLogLabel() ?? "Playlist",
            hint: error.hint,
            muteForever: () =>
                SettingsStore.getInstance().patchMusicSettings({ collections: { showAccessHints: false } }),
        });
    }

    toggleCollapsed(): void {
        const attrs = this.getAttributes();
        if (!attrs) return;
        this.updateAttributes({ collapsed: !attrs.collapsed });
    }

    toggleLive(): void {
        const attrs = this.getAttributes();
        if (!attrs || attrs.collectionKind !== "playlist") return;
        this.updateAttributes({ live: { ...attrs.live, enabled: !(attrs.live?.enabled ?? true) } });
    }

    private summaryMessage(): string {
        const attrs = this.getAttributes();
        const count = attrs?.totalCount ?? attrs?.childTaskIds.length ?? 0;
        const label = count === 1 ? "track" : "tracks";
        const notes = [
            attrs?.truncated ? "truncated" : "",
            attrs?.alreadyQueued ? `${attrs.alreadyQueued} already in the queue elsewhere` : "",
            attrs?.unavailable ? `${attrs.unavailable} not available in your country` : "",
        ].filter(Boolean);
        return notes.length > 0 ? `${count} ${label} (${notes.join(", ")})` : `${count} ${label}`;
    }

    // Shared by start() (fresh) and refetch() (idempotent — only childTaskIds already
    // present are skipped, so calling this again just appends anything new).
    private async fetchAndSpawn(signal?: AbortSignal): Promise<void> {
        this.fetching = true;
        try {
            const attrs = this.getAttributes();
            if (!attrs) throw new Error("Collection task missing attributes");

            const url = attrs.userInput.url;
            const serviceKey = attrs.recognizedServiceKey;
            if (!serviceKey) {
                throw new Error(`No metadata service recognized the URL: ${url}`);
            }
            const expand = metadataServiceRegistry.getConstructor(serviceKey)?.expandCollection;
            if (!expand) {
                throw new Error(`Service "${serviceKey}" does not support expanding albums/playlists`);
            }

            this.status.set({
                type: StatusType.Processing,
                message: attrs.childTaskIds.length > 0 ? "Refetching…" : "Fetching track list…",
                timeTracking: true,
                progress: 0,
            });

            throwIfAborted(signal);
            const expansion = await untilAborted(
                metadataLimiter.run(() => expand(url, this.logger, this)),
                signal
            );
            throwIfAborted(signal);

            const { defaultMaxTracks } = getMusicSettings().collections;
            const cappedUrls = expansion.trackUrls.slice(0, defaultMaxTracks);
            const truncated = Boolean(expansion.truncated) || expansion.trackUrls.length > cappedUrls.length;

            const orchestrator = TaskOrchestrator.getInstance();
            const existingChildIds = new Set(attrs.childTaskIds);
            const existingOrchestratorIds = new Set(orchestrator.getTasks().map((t) => t.getId()));

            const newChildren = [];
            const newChildIds: string[] = [];
            let alreadyQueued = 0;
            for (const trackUrl of cappedUrls) {
                const id = taskIdFromUrl(trackUrl);
                if (existingChildIds.has(id)) continue; // already a child (refetch path)
                if (existingOrchestratorIds.has(id)) {
                    // Same track already exists elsewhere in the queue (e.g. imported
                    // standalone before this collection) — don't duplicate/crash on the
                    // id collision, just leave it where it is.
                    this.logger.debug(`Skipping track already in queue: ${trackUrl}`);
                    alreadyQueued++;
                    continue;
                }
                newChildren.push(
                    buildTrackTask(trackUrl, {
                        toTag: attrs.toTag,
                        toDownload: attrs.toDownload,
                        parentTaskId: this.getId(),
                    })
                );
                newChildIds.push(id);
            }
            if (newChildren.length > 0) {
                orchestrator.addTasks(newChildren);
                emitTasksAdded(newChildIds);
                // Auto-imported tracks start working right away rather than sitting
                // pending until a manual Run All. They join the batch that is running
                // (which may be limited to some ids), else make one of their own, so
                // this never touches unrelated pending tasks.
                if (!orchestrator.join(newChildIds)) {
                    orchestrator.processTasks(new Set(newChildIds)).catch(() => {});
                }
            }

            // The list as it is now, not as it was before the await: the user may have moved tracks of this
            // collection into a group meanwhile, and writing the old list back would put them back.
            const currentChildIds = this.getAttributes()?.childTaskIds ?? attrs.childTaskIds;
            if (alreadyQueued > 0) {
                this.logger.info(`${alreadyQueued} track(s) of this list are already in the queue and were left there`);
            }
            this.updateAttributes({
                name: expansion.name,
                ownerName: expansion.ownerName,
                totalCount: expansion.totalCount,
                truncated,
                alreadyQueued: alreadyQueued > 0 ? alreadyQueued : undefined,
                unavailable: expansion.unavailable ? expansion.unavailable : undefined,
                childTaskIds: [...currentChildIds, ...newChildIds],
                live:
                    attrs.collectionKind === "playlist"
                        ? { enabled: attrs.live?.enabled ?? true, lastFetchedAt: new Date() } // a success clears the backoff
                        : attrs.live,
            });
        } finally {
            this.fetching = false;
        }
    }
}
