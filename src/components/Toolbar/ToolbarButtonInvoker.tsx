import { Box, Text, type DOMElement } from "ink";
import React, { useLayoutEffect, useRef } from "react";
import stringWidth from "string-width";
import { type ToolbarButtonHook } from "./Toolbar";
import { useToolbarButtonMouse } from "./useToolbarButtonMouse";
import { useHoverTarget } from "#base/mouse/useMouseTarget";
import { getScreenBounds } from "#base/mouse/screenBounds";
import { toolbarAnchor } from "#base/toolbarAnchor";
import { useToolbarActionsRef } from "#contexts/ToolbarActionsContext";
import { useTheme } from "#base/themeContext";
import { AnimatedIcon, Icon } from "#components/AnimatedIcon";

export const ToolbarButtonInvoker = ({
    hook,
    isSelected,
    index,
    onWidth,
}: {
    hook: ToolbarButtonHook;
    isSelected: boolean;
    index: number;
    /** Told the columns the button takes, each time they change. */
    onWidth: (index: number, width: number) => void;
}) => {
    const theme = useTheme();
    const actionsRef = useToolbarActionsRef();
    const { enabled, label, icon, inProgress, color, bold, italic, onPress } = hook({ isSelected });
    const boxRef = useRef<DOMElement>(null);
    useToolbarButtonMouse(boxRef, index);
    const isHovered = useHoverTarget(boxRef);

    // Register the current onPress for this button index into the shared ref.
    // Runs on every render so the handler always sees the latest closure.
    useLayoutEffect(() => {
        // Remembers where the button is, for a menu that drops down from it (see `toolbarAnchor`).
        actionsRef.current[index] = onPress
            ? () => {
                  toolbarAnchor.set(getScreenBounds(boxRef.current));
                  onPress();
              }
            : undefined;
    });

    // Both paddings, the icon (the spinner is one cell), the gap and the label.
    const width = enabled ? 3 + (inProgress ? 1 : stringWidth(icon ?? "")) + stringWidth(label ?? "") : 0;
    useLayoutEffect(() => onWidth(index, width), [onWidth, index, width]);

    if (!enabled) return null;

    const textColor = isSelected ? theme.ui.background : (color as string | undefined);

    return (
        <Box
            ref={boxRef}
            key={index}
            paddingX={1}
            backgroundColor={isSelected ? color : isHovered ? theme.ui.rowBackground.regular.hover : undefined}
            overflow="hidden"
            flexShrink={0}
            gap={1}
        >
            {inProgress ? (
                <AnimatedIcon icon={Icon.Dots} interval={80} color={textColor} />
            ) : (
                <Text color={textColor} bold={bold} italic={italic}>
                    {icon}
                </Text>
            )}
            <Text color={textColor} bold={bold} italic={italic} wrap="truncate-end">
                {label}
            </Text>
        </Box>
    );
};
