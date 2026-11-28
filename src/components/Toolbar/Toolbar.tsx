import React, { useCallback, useState } from "react";
import { Box, Text } from "ink";
import stringWidth from "string-width";
import { APP_NAME, fitToolbar } from "./fitToolbar";
import { useTheme } from "#base/themeContext";
import { useFocusActions, useFocusChrome, useFocusSecondaryPanel } from "#contexts/FocusContext";
import { ToolbarButtonInvoker } from "./ToolbarButtonInvoker";
import { TOOLBAR_BUTTONS } from "./toolbarButtons";
import { Separator } from "../Separator";
import { TabBar, type TabDef } from "../TabBar";
import { type PrimaryMode } from "#types/focus";
import { type UpdateInfo } from "#updater/updateChecker";
import { UpdateBadge } from "./UpdateBadge";
import { VolumeButton } from "./VolumeButton";
import { useCurrentSessionName } from "./useCurrentSessionName";
import { APP_VERSION } from "#constants";
import { ChatTitleBar } from "../ChatPanel/ChatTitleBar";

export type ToolbarButtonHook = ({ isSelected }: { isSelected: boolean }) => {
    enabled: boolean;
    label?: string;
    icon?: string;
    inProgress?: boolean;
    color?: React.ComponentProps<typeof Text>["color"];
    bold?: boolean;
    italic?: boolean;
    onPress?: () => void;
};

/**
 * Terminal cell where the 😉 logo is drawn: the row below the top separator, after the
 * left border and `paddingX`. The welcome intro shrinks its mascot onto it when closing,
 * so keep this in sync with the layout below.
 */
export const TOOLBAR_LOGO_CELL = { x: 2, y: 1 } as const;

export const Toolbar = ({
    width,
    updateInfo,
    chatWidth,
}: {
    width: number;
    updateInfo?: UpdateInfo | null;
    /** Width of the docked chat, if there is one: the view tabs then stop where it starts, and its title takes the rest of the line. */
    chatWidth?: number;
}) => {
    const theme = useTheme();
    const { activeWindow, toolbar } = useFocusChrome();
    const isActive = activeWindow === "toolbar";
    const height = toolbar.height;
    const currentSessionName = useCurrentSessionName();

    // The width of each button, reported by the button itself when its label changes.
    const [buttonWidths, setButtonWidths] = useState<number[]>(() => TOOLBAR_BUTTONS.map(() => 0));
    const reportButtonWidth = useCallback((index: number, buttonWidth: number) => {
        setButtonWidths((widths) =>
            widths[index] === buttonWidth ? widths : widths.map((w, i) => (i === index ? buttonWidth : w))
        );
    }, []);
    // The rest of the line gives way as the room runs out, so that the volume button stays.
    const fit = fitToolbar({
        width,
        buttonsWidth: buttonWidths.reduce((sum, w) => sum + w, 0),
        sessionName: currentSessionName,
        version: APP_VERSION,
        updateVersion: updateInfo?.latestVersion,
    });
    const name = "😉 " + (fit.showAppName ? APP_NAME : "");
    const nameWidth = stringWidth(name);
    const splitPositions = [nameWidth + 3];

    return (
        <>
            <Separator width={width} type="top" splitPositions={splitPositions} />
            <Box
                borderStyle="single"
                borderColor={theme.ui.border}
                borderBackgroundColor={theme.ui.background}
                borderTop={false}
                borderBottom={false}
                paddingX={1}
                overflow="hidden"
                display={"flex"}
                height={height}
                gap={1}
            >
                <Box
                    borderStyle="single"
                    borderColor={theme.ui.border}
                    borderBackgroundColor={theme.ui.background}
                    borderTop={false}
                    borderBottom={false}
                    borderLeft={false}
                    width={nameWidth + 2}
                    minWidth={nameWidth + 2}
                    height={height}
                    overflow="hidden"
                    flexShrink={0}
                >
                    <Text color={theme.action.primary} bold={true}>
                        {name}
                    </Text>
                </Box>

                <Box height={height} marginRight={1} flexGrow={1} flexShrink={0}>
                    {TOOLBAR_BUTTONS.map((hook, index) => {
                        const isSelected = isActive && toolbar.selectedButtonIndex === index;

                        return (
                            <ToolbarButtonInvoker
                                key={index}
                                hook={hook}
                                isSelected={isSelected}
                                index={index}
                                onWidth={reportButtonWidth}
                            />
                        );
                    })}
                </Box>

                <Box
                    flexDirection={"row"}
                    display={"flex"}
                    justifyContent="flex-end"
                    gap={1}
                    height={height}
                    flexShrink={1}
                >
                    {currentSessionName && fit.showSessionName && (
                        <>
                            <Text color={theme.text.heading} bold={true} wrap="truncate-end">
                                {currentSessionName}
                            </Text>
                            <Box flexShrink={0}>
                                <Text dimColor>·</Text>
                            </Box>
                        </>
                    )}
                    <VolumeButton
                        compact={fit.compactVolume}
                        isSelected={isActive && toolbar.selectedButtonIndex === TOOLBAR_BUTTONS.length}
                        index={TOOLBAR_BUTTONS.length}
                    />
                    {updateInfo ? (
                        <UpdateBadge
                            version={updateInfo.latestVersion}
                            short={fit.shortBadge}
                            isSelected={isActive && toolbar.selectedButtonIndex === TOOLBAR_BUTTONS.length + 1}
                            index={TOOLBAR_BUTTONS.length + 1}
                        />
                    ) : (
                        fit.showVersion && (
                            <Box flexShrink={0}>
                                <Text dimColor>v{APP_VERSION}</Text>
                            </Box>
                        )
                    )}
                </Box>
            </Box>
            <PrimaryModeTabBar width={width} splitPos={splitPositions[0] ?? 0} chatWidth={chatWidth} />
        </>
    );
};

/** The views of the task list; the brackets show each one's live key (`global.*View`). */
const PRIMARY_TABS: TabDef[] = [
    { key: "metadata", label: "Metadata view", shortcutId: "global.metadataView" },
    { key: "download", label: "Download view", shortcutId: "global.downloadView" },
    { key: "stems", label: "Stems view", shortcutId: "global.stemsView" },
];

const PrimaryModeTabBar: React.FC<{ width: number; splitPos: number; chatWidth?: number }> = ({
    width,
    splitPos,
    chatWidth,
}) => {
    const { primaryMode } = useFocusSecondaryPanel();
    const { setPrimaryMode } = useFocusActions();

    return (
        <TabBar
            // With the chat docked the tabs sit above the main panels, like the ones below them, and the line goes on
            // into the chat's title.
            width={chatWidth === undefined ? width : width - chatWidth}
            endChar={chatWidth === undefined ? undefined : "┬"}
            trailing={chatWidth === undefined ? undefined : <ChatTitleBar width={chatWidth} />}
            tabs={PRIMARY_TABS}
            activeTabKey={primaryMode}
            splitPos={splitPos}
            onSelect={(key) => setPrimaryMode(key as PrimaryMode)}
        />
    );
};
