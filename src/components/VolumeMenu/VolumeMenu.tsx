import React, { useEffect, useRef, useSyncExternalStore } from "react";
import { Box, Text, type DOMElement } from "ink";
import { isMouseTargetActive } from "#base/mouse/clickableWindows";
import { mouseRegistry } from "#base/mouse/mouse";
import { getVisibleScreenBounds } from "#base/mouse/screenBounds";
import { useClickTarget, useWheelTarget } from "#base/mouse/useMouseTarget";
import { screenSelection } from "#base/selection/screenSelection";
import { toolbarAnchor } from "#base/toolbarAnchor";
import { useTheme } from "#base/themeContext";
import { useFocusActions, useFocusChrome } from "#contexts/FocusContext";
import { useShortcuts } from "#hooks/useShortcuts";
import { flushVolume, getVolume, setVolumeLevel, stepVolume, subscribeToVolume, toggleMute } from "#utils/volume";
import { Hint } from "../Hint";
import { knobCell, VOLUME_TRACK_WIDTH, volumeAtCell } from "./volumeTrack";

const WIDTH = 42;
const WINDOW = "volumeMenu";

/**
 * `♪ ━━━━━━━━━━●────────── 50%`. Click or drag the track to set the volume, wheel over it to step it, click `♪` to
 * mute.
 */
const VolumeSlider: React.FC = () => {
    const theme = useTheme();
    const { level, muted } = useSyncExternalStore(subscribeToVolume, getVolume);
    const rowRef = useRef<DOMElement>(null);
    const iconRef = useRef<DOMElement>(null);
    const trackRef = useRef<DOMElement>(null);

    useClickTarget(iconRef, toggleMute, { window: WINDOW });
    useWheelTarget(rowRef, (delta) => stepVolume(delta > 0 ? -1 : 1), { window: WINDOW });

    // A press on the track starts a drag, which then follows the pointer wherever it goes until the button is up.
    useEffect(() => {
        let dragging = false;
        const isOnTrack = (x: number, y: number) => {
            if (!isMouseTargetActive(WINDOW)) return false;
            const bounds = getVisibleScreenBounds(trackRef.current);
            return !!bounds && y === bounds.y && x >= bounds.x && x < bounds.x + bounds.width;
        };
        const follow = (x: number) => {
            const bounds = getVisibleScreenBounds(trackRef.current);
            if (bounds) setVolumeLevel(volumeAtCell(x - bounds.x));
        };
        // That drag is the slider's: it must not select (and copy) the text it passes over.
        const release = screenSelection.reserveDrag(isOnTrack);
        const unsubscribe = mouseRegistry.subscribe((event) => {
            if (event.type === "press") {
                dragging = event.button === "left" && isOnTrack(event.x, event.y);
                if (dragging) follow(event.x);
            } else if (dragging && event.button === "left") {
                follow(event.x);
                if (event.type === "release") dragging = false;
            } else if (event.type === "move") {
                // The button came up where the terminal could not tell us.
                dragging = false;
            }
        });
        return () => {
            release();
            unsubscribe();
        };
    }, []);

    const knob = knobCell(level);
    const color = muted ? theme.text.muted : theme.action.primary;

    return (
        <Box ref={rowRef} flexDirection="row" flexShrink={0}>
            <Box ref={iconRef} flexShrink={0} paddingRight={1}>
                <Text color={color}>♪</Text>
            </Box>
            <Box ref={trackRef} flexShrink={0} width={VOLUME_TRACK_WIDTH}>
                <Text color={color}>{"━".repeat(knob)}●</Text>
                <Text dimColor>{"─".repeat(VOLUME_TRACK_WIDTH - 1 - knob)}</Text>
            </Box>
            <Box flexShrink={0} width={6} justifyContent="flex-end">
                <Text color={muted ? theme.text.muted : theme.text.secondary}>{muted ? "mute" : `${level}%`}</Text>
            </Box>
        </Box>
    );
};

/**
 * The drop-down under the toolbar's volume button: the slider. ←/→ step the volume, M mutes; Esc, Enter or a click
 * anywhere else closes it.
 */
export const VolumeMenu: React.FC<{ terminalWidth: number }> = ({ terminalWidth }) => {
    const theme = useTheme();
    const { switchBack } = useFocusActions();
    const { activeWindow } = useFocusChrome();
    const isOpen = activeWindow === WINDOW;
    const menuRef = useRef<DOMElement>(null);

    useShortcuts({
        id: "volumeMenu",
        isActive: isOpen,
        exclusive: true,
        priority: 300,
        shortcuts: [
            {
                id: "volumeMenu.quieter",
                defaultShortcut: { key: "leftArrow" },
                label: "Quieter",
                handler: () => stepVolume(-1),
            },
            {
                id: "volumeMenu.louder",
                defaultShortcut: { key: "rightArrow" },
                label: "Louder",
                handler: () => stepVolume(1),
            },
            {
                id: "volumeMenu.mute",
                defaultShortcut: { input: "m" },
                label: "Mute/unmute",
                handler: () => toggleMute(),
            },
            {
                id: "volumeMenu.confirm",
                defaultShortcut: { key: "return" },
                label: "Done",
                handler: () => switchBack(),
            },
            {
                id: "volumeMenu.cancel",
                defaultShortcut: { key: "escape" },
                label: "Close",
                handler: () => switchBack(),
            },
        ],
    });

    // Closing saves at once: Settings copies the saved settings as it opens, and its save would put the old volume back.
    useEffect(() => {
        if (!isOpen) return;
        return flushVolume;
    }, [isOpen]);

    // A click anywhere outside the menu closes it. (The press that opened it was dispatched before this subscribed.)
    const closeRef = useRef(switchBack);
    useEffect(() => {
        closeRef.current = switchBack;
    });
    useEffect(() => {
        if (!isOpen) return;
        return mouseRegistry.subscribe((event) => {
            if (event.type !== "press" || event.button !== "left") return;
            const bounds = getVisibleScreenBounds(menuRef.current);
            const inside =
                !!bounds &&
                event.x >= bounds.x &&
                event.x < bounds.x + bounds.width &&
                event.y >= bounds.y &&
                event.y < bounds.y + bounds.height;
            if (!inside) closeRef.current();
        });
    }, [isOpen]);

    if (!isOpen) return null;

    const width = Math.min(WIDTH, terminalWidth);
    const anchor = toolbarAnchor.get();
    // Under the button, lined up with its right edge (it sits at the right of the toolbar), and never off the screen.
    const rightEdge = anchor ? anchor.x + anchor.width : terminalWidth;
    const left = Math.max(0, Math.min(rightEdge - width, terminalWidth - width));
    const top = anchor ? anchor.y + anchor.height : 2;

    return (
        <Box position="absolute" top={top} left={left}>
            <Box
                ref={menuRef}
                flexDirection="column"
                borderStyle="round"
                borderColor={theme.ui.modalBorder}
                borderBackgroundColor={theme.ui.background}
                backgroundColor={theme.ui.background}
                paddingX={1}
                width={width}
                flexShrink={0}
            >
                <Box justifyContent="center">
                    <VolumeSlider />
                </Box>
                <Box marginTop={1} flexDirection="row">
                    <Hint label="Adjust" shortcutIds={["volumeMenu.quieter", "volumeMenu.louder"]} />
                    <Hint label="Mute" shortcutId="volumeMenu.mute" />
                    <Hint label="Close" shortcutId="volumeMenu.cancel" />
                </Box>
            </Box>
        </Box>
    );
};
