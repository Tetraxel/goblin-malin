import { LogLevel } from "#base/logger/types";
import { type Shortcut } from "#types/actions";

export type AppSettings = {
    general: {
        reopenLastSession: boolean;
        animationsEnabled: boolean;
        /**
         * Let Ink redraw only the screen lines that changed, instead of the whole screen for every frame: 2-4x
         * fewer bytes for the terminal to parse (a held arrow key in 200x60: 30 KB -> 15 KB per frame), for a
         * few ms of extra work in the app. Read once at start-up. Defaults to on for Windows (ConPTY / Windows
         * Terminal pay for every byte), off elsewhere.
         */
        reduceTerminalOutput: boolean;
        /**
         * Drag the mouse over any text on the screen and it is copied to the clipboard when the button is released
         * (Alt+drag: a rectangle). Off: the app leaves the mouse drag alone (the terminal's own selection, usually
         * Shift+drag, still works).
         */
        copyOnSelect: boolean;
        /** The volume set from the toolbar, 0–100: every sound the app plays. Written through `utils/volume.ts`. */
        volume: number;
        volumeMuted: boolean;
        theme: string;
        showWelcomeTutorial: boolean;
        checkForUpdates: boolean;
        cacheEnabled: boolean;
        /**
         * Concurrency budgets. `maxParallelTasks` caps how many tasks the orchestrator
         * runs at once; the per-stage caps shape what those tasks may do simultaneously
         * — metadata fetches hit rate-limited APIs (keep low), downloads are IO-bound
         * (can scale higher). Raising `maxParallelTasks` + `maxParallelDownloads`
         * together is how download throughput scales without hammering metadata APIs.
         */
        concurrency: {
            maxParallelTasks: number;
            maxParallelMetadata: number;
            maxParallelDownloads: number;
        };
    };
    logs: {
        /** Minimum level shown in the log panel (file transport always keeps debug). */
        logLevel: LogLevel;
        /** When a task is focused, also show logs not attributed to any task. */
        includeGlobalLogsInFocusedTask: boolean;
    };
    /** User-remapped key bindings. Keys are shortcut action IDs, values override defaults. */
    keybindings: Record<string, Shortcut>;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
    general: {
        reopenLastSession: true,
        animationsEnabled: true,
        reduceTerminalOutput: process.platform === "win32",
        copyOnSelect: true,
        volume: 50,
        volumeMuted: false,
        theme: "dark",
        showWelcomeTutorial: true,
        checkForUpdates: true,
        cacheEnabled: true,
        concurrency: {
            // Defaults are >= the previous hardcoded cap of 3 everywhere, so no run
            // gets slower; raise these to scale parallelism up.
            maxParallelTasks: 4,
            maxParallelMetadata: 3,
            maxParallelDownloads: 4,
        },
    },
    logs: {
        logLevel: LogLevel.INFO,
        includeGlobalLogsInFocusedTask: false,
    },
    keybindings: {},
};
