import React, { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { Box, Text, type DOMElement } from "ink";
import { useHoverTarget } from "#base/mouse/useMouseTarget";
import { getScreenBounds } from "#base/mouse/screenBounds";
import { toolbarAnchor } from "#base/toolbarAnchor";
import { useTheme } from "#base/themeContext";
import { useFocusActions } from "#contexts/FocusContext";
import { useToolbarActionsRef } from "#contexts/ToolbarActionsContext";
import { getVolume, subscribeToVolume } from "#utils/volume";
import { useToolbarButtonMouse } from "./useToolbarButtonMouse";

/**
 * The `♪ 50%` button at the right of the toolbar: opens the slider (`VolumeMenu`) under itself. `compact` leaves the
 * level out (a narrow terminal); muted, it then reads `♪×`.
 */
export const VolumeButton: React.FC<{ isSelected: boolean; index: number; compact: boolean }> = ({
    isSelected,
    index,
    compact,
}) => {
    const theme = useTheme();
    const { switchWindow } = useFocusActions();
    const actionsRef = useToolbarActionsRef();
    const { level, muted } = useSyncExternalStore(subscribeToVolume, getVolume);
    const boxRef = useRef<DOMElement>(null);
    useToolbarButtonMouse(boxRef, index);
    const isHovered = useHoverTarget(boxRef);

    useLayoutEffect(() => {
        actionsRef.current[index] = () => {
            toolbarAnchor.set(getScreenBounds(boxRef.current));
            switchWindow("volumeMenu");
        };
    });

    const textColor = isSelected ? theme.ui.background : muted ? theme.text.muted : theme.text.secondary;
    return (
        <Box
            ref={boxRef}
            paddingX={1}
            gap={1}
            flexShrink={0}
            backgroundColor={
                isSelected ? theme.action.primary : isHovered ? theme.ui.rowBackground.regular.hover : undefined
            }
        >
            <Text color={textColor}>{compact && muted ? "♪×" : "♪"}</Text>
            {!compact && <Text color={textColor}>{muted ? "mute" : `${level}%`}</Text>}
        </Box>
    );
};
