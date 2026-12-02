import { describe, expect, it } from "vitest";
import stringWidth from "string-width";
import { APP_NAME, fitToolbar, updateBadgeText, type ToolbarFit } from "#components/Toolbar/fitToolbar";

/** The buttons with "No task to run", and with "Stop 12 selected tasks". */
const IDLE = 82;
const RUNNING = 90;

type Input = Omit<Parameters<typeof fitToolbar>[0], "width" | "version">;

/** The columns the line takes as `fit` draws it, the session name at its shortest. */
function used(fit: ToolbarFit, { buttonsWidth, sessionName, updateVersion }: Input): number {
    const logo = stringWidth("😉 " + (fit.showAppName ? APP_NAME : "")) + 2;
    const right = [fit.compactVolume ? 4 : 8];
    if (fit.showSessionName && sessionName) right.push(Math.min(8, stringWidth(sessionName)), 1);
    if (updateVersion) right.push(stringWidth(updateBadgeText(updateVersion, fit.shortBadge)) + 2);
    else if (fit.showVersion) right.push("v0.3.0".length);
    const rightWidth = right.reduce((sum, w) => sum + w, 0) + right.length - 1;
    // Borders and padding, the two gaps, and the margin after the buttons.
    return 4 + logo + 2 + buttonsWidth + 1 + rightWidth;
}

const fitAt = (width: number, input: Input) => fitToolbar({ width, version: "0.3.0", ...input });

describe("fitToolbar", () => {
    const cases: [string, Input][] = [
        ["idle", { buttonsWidth: IDLE, sessionName: null }],
        ["running", { buttonsWidth: RUNNING, sessionName: null }],
        ["a named session", { buttonsWidth: IDLE, sessionName: "A rather long session name" }],
        ["an update", { buttonsWidth: IDLE, sessionName: null, updateVersion: "0.4.0" }],
        ["everything", { buttonsWidth: RUNNING, sessionName: "Mix", updateVersion: "10.12.14" }],
    ];

    it.each(cases)("never takes more than the terminal has: %s", (_, input) => {
        const narrowest = used(fitAt(0, input), input);
        for (let width = narrowest; width <= 200; width++) {
            expect(used(fitAt(width, input), input), `at ${width} columns`).toBeLessThanOrEqual(width);
        }
    });

    it("shows everything on a wide terminal", () => {
        expect(fitAt(200, { buttonsWidth: RUNNING, sessionName: "Mix", updateVersion: "0.4.0" })).toMatchObject({
            compactVolume: false,
            showSessionName: true,
            showAppName: true,
            shortBadge: false,
        });
        expect(fitAt(128, { buttonsWidth: IDLE, sessionName: null }).showVersion).toBe(true);
    });

    it("gives way to a longer Run button", () => {
        expect(fitAt(121, { buttonsWidth: IDLE, sessionName: null }).showVersion).toBe(true);
        expect(fitAt(121, { buttonsWidth: RUNNING, sessionName: null }).showVersion).toBe(false);
    });

    it("shortens the update badge before it drops the app's name", () => {
        expect(fitAt(128, { buttonsWidth: IDLE, sessionName: null, updateVersion: "0.4.0" })).toMatchObject({
            shortBadge: true,
            showAppName: true,
        });
    });

    it("keeps the session name when the app's name and the volume's level have to go", () => {
        expect(fitAt(110, { buttonsWidth: IDLE, sessionName: "Friday night" })).toMatchObject({
            showSessionName: true,
            showAppName: false,
            compactVolume: true,
        });
    });
});
