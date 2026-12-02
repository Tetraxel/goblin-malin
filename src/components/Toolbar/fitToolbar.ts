/**
 * What the toolbar's line has room for. Its buttons never shrink and their labels change ("Stop 12 selected tasks"), so
 * this is worked out from the width they really take, not from fixed terminal widths.
 */
import stringWidth from "string-width";

export const APP_NAME = "Goblin Malin";

export const updateBadgeText = (version: string, short: boolean): string =>
    short ? `↑ v${version}` : `Update available v${version}`;

/** The frame and padding, the logo with its divider, the gaps between the line's parts and the margin after the buttons. */
const CHROME_WIDTH = 4 + (stringWidth("😉 ") + 2) + 2 + 1;
/** `♪ 100%` and its padding. Always the widest level, so that changing the volume moves nothing. */
const VOLUME_WIDTH = 8;
/** `♪×` (muted) and its padding. */
const COMPACT_VOLUME_WIDTH = 4;
/** A session name that has less room than this (or than its own length) says nothing. */
const MIN_SESSION_NAME_WIDTH = 8;
const BADGE_PADDING = 2;

export type ToolbarFit = {
    compactVolume: boolean;
    showSessionName: boolean;
    showAppName: boolean;
    showVersion: boolean;
    shortBadge: boolean;
};

export function fitToolbar({
    width,
    buttonsWidth,
    sessionName,
    version,
    updateVersion,
}: {
    width: number;
    buttonsWidth: number;
    sessionName: string | null;
    version: string;
    updateVersion?: string;
}): ToolbarFit {
    const fit: ToolbarFit = {
        compactVolume: true,
        showSessionName: false,
        showAppName: false,
        showVersion: false,
        shortBadge: true,
    };
    const badgeWidth = (short: boolean) => stringWidth(updateBadgeText(updateVersion ?? "", short)) + BADGE_PADDING;
    // The volume button and, when there is an update, its badge are always there (each after a gap of 1).
    let spare = width - CHROME_WIDTH - buttonsWidth - COMPACT_VOLUME_WIDTH - (updateVersion ? 1 + badgeWidth(true) : 0);

    // What comes back as there is room, the most wanted first. The first that does not fit ends the list, so a narrower
    // terminal never shows something a wider one leaves out.
    const extras: { cost: number; add: () => void }[] = [];
    if (sessionName) {
        // The name, "·" and a gap on each side of it. A longer name is cut short by the layout.
        const cost = Math.min(stringWidth(sessionName), MIN_SESSION_NAME_WIDTH) + 3;
        extras.push({ cost, add: () => (fit.showSessionName = true) });
    }
    extras.push({ cost: VOLUME_WIDTH - COMPACT_VOLUME_WIDTH, add: () => (fit.compactVolume = false) });
    extras.push({ cost: stringWidth(APP_NAME), add: () => (fit.showAppName = true) });
    extras.push(
        updateVersion
            ? { cost: badgeWidth(false) - badgeWidth(true), add: () => (fit.shortBadge = false) }
            : { cost: 1 + stringWidth(`v${version}`), add: () => (fit.showVersion = true) }
    );

    // The version and the full badge sit beside the whole session name, not a cut one.
    const sessionOverflow = sessionName ? Math.max(0, stringWidth(sessionName) - MIN_SESSION_NAME_WIDTH) : 0;
    for (const [i, { cost, add }] of extras.entries()) {
        const needed = i === extras.length - 1 ? cost + sessionOverflow : cost;
        if (needed > spare) break;
        spare -= cost;
        add();
    }
    return fit;
}
