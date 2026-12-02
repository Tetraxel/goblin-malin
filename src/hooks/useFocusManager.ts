import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { useScreenSize } from "./useScreenSize";
import { type SetupWizardConfig } from "#base/setupWizard";
import { type PrimaryMode, type SecondaryTab } from "#types/focus";
import { taskCursorBridge } from "#base/bridges/taskCursorBridge";
import { taskSelectionBridge } from "#base/bridges/taskSelectionBridge";

export type CursorPosition =
    | { type: "compiled" }
    | { type: "group"; groupIndex: number }
    | { type: "result"; groupIndex: number; resultIndex: number };

/** A new value, or a function of the previous one so several wheel notches in one stdin read accumulate. */
export type Updater<T> = T | ((prev: T) => T);

// Fixed rows that never change regardless of terminal size.
// toolbarRows = top separator + toolbar content + bottom separator.
// ActionBar is now rendered inside TaskListPanel (not counted here).
const LAYOUT = {
    toolbarRows: 3,
    overheadRows: 3, // separatorBeforeFooter(1) + footer(2)
} as const;

function computeContentHeight(terminalHeight: number): number {
    return Math.max(10, terminalHeight - LAYOUT.toolbarRows - LAYOUT.overheadRows);
}

function initLayout(terminalHeight: number) {
    const contentHeight = computeContentHeight(terminalHeight);
    const taskListHeight = Math.floor(contentHeight / 2);
    const secondaryPanelHeight = contentHeight - taskListHeight;
    return { taskListHeight, secondaryPanelHeight, contentHeight };
}

export type FocusableWindow =
    | "toolbar"
    | "taskList"
    | "logPanel"
    | "footer"
    | "prompt"
    | "secondaryPanel"
    | "settingsModal"
    | "sessionsModal"
    | "archiveModal"
    | "importModal"
    | "startModal"
    | "setupWizardModal"
    | "welcomeModal"
    | "updateModal"
    | "confirmModal"
    | "listDialog"
    | "inputDialog"
    | "matrixDialog"
    | "tempCleanupModal"
    | "actionsMenu"
    | "volumeMenu"
    | "chatPanel";

export interface FocusState {
    activeWindow: FocusableWindow;
    previousWindow: FocusableWindow | undefined;
    returningFromWindow: FocusableWindow | undefined;
    toolbar: {
        selectedButtonIndex: number;
        height: number;
    };
    taskList: {
        selectedTaskIndex: number;
        selectedColumnIndex: number;
        selectedTaskIds: Set<string>;
        /**
         * Where a Ctrl+Shift range selection started, and what was selected before it — so the
         * range can grow and shrink around the anchor without losing earlier Ctrl+click picks.
         */
        selectionAnchor: { index: number; base: Set<string> } | null;
        width: number;
        isHeaderFocused: boolean;
    };
    logPanel: {
        selectedLogIndex: number;
        width: number;
    };
    footer: {
        height: number;
    };
    layout: {
        taskListHeight: number;
        secondaryPanelHeight: number;
        contentHeight: number;
    };
    prompt: Record<string, never>;
    secondaryPanel: {
        primaryMode: PrimaryMode;
        subTab: SecondaryTab;
        selectedRowIndex: number;
        scrollOffset: number;
        sourcesPanel: {
            cursor: CursorPosition;
            showDiscoverySources: boolean;
            innerFocus: "list" | "detail";
            selectedFieldIndex: number;
        };
    };
    modal: {
        type: "settings" | "import" | "welcome" | null;
    };
    wizardConfig: SetupWizardConfig | null;
    wizardOnDisable: (() => void) | null;
    isEditingField: boolean;
}

// The internal state omits primaryMode — the mode lives in App (it drives the
// column derivation above the FocusProvider) and is injected into the derived
// state below so consumers keep reading it from the secondaryPanel slice.
type InternalFocusState = Omit<FocusState, "secondaryPanel"> & {
    secondaryPanel: Omit<FocusState["secondaryPanel"], "primaryMode">;
};

/**
 * Clamps the task cursor into the list and drops multi-selected ids that no longer exist.
 * Returns the same object when nothing needs fixing, so callers can skip the state update.
 */
export function reconcileTaskSelection(taskList: FocusState["taskList"], taskIds: string[]): FocusState["taskList"] {
    const maxIndex = Math.max(0, taskIds.length - 1);
    const selectedTaskIndex = Math.min(taskList.selectedTaskIndex, maxIndex);
    const alive = new Set(taskIds);
    const hasStaleIds = [...taskList.selectedTaskIds].some((id) => !alive.has(id));
    if (selectedTaskIndex === taskList.selectedTaskIndex && !hasStaleIds) return taskList;
    return {
        ...taskList,
        selectedTaskIndex,
        selectedTaskIds: hasStaleIds
            ? new Set([...taskList.selectedTaskIds].filter((id) => alive.has(id)))
            : taskList.selectedTaskIds,
        // An anchor index/base from before the removal no longer lines up with the list.
        selectionAnchor: null,
    };
}

export const useFocusManager = ({
    toolbarButtonCount,
    taskIds,
    taskColumnCount,
    primaryMode,
    onPrimaryModeChange,
}: {
    toolbarButtonCount: number;
    /** Ids of the visible tasks, in display order. */
    taskIds: string[];
    taskColumnCount: number;
    primaryMode: PrimaryMode;
    onPrimaryModeChange: (mode: PrimaryMode) => void;
}) => {
    const taskCount = taskIds.length;
    const { height: terminalHeight, width: terminalWidth } = useScreenSize();

    // Stores the user's explicit task-list height; clamped in the layout memo on resize.
    const [manualTaskListHeight, setManualTaskListHeight] = useState(() => initLayout(terminalHeight).taskListHeight);

    const layout = useMemo(() => {
        const contentHeight = computeContentHeight(terminalHeight);
        const taskListHeight = Math.max(5, Math.min(manualTaskListHeight, contentHeight - 5));
        return { taskListHeight, secondaryPanelHeight: contentHeight - taskListHeight, contentHeight };
    }, [terminalHeight, manualTaskListHeight]);

    const [focusState, setFocusState] = useState<InternalFocusState>(() => ({
        activeWindow: "toolbar",
        previousWindow: undefined,
        returningFromWindow: undefined,
        toolbar: {
            height: 1,
            selectedButtonIndex: 0,
        },
        taskList: {
            selectedTaskIndex: 0,
            selectedColumnIndex: 2,
            selectedTaskIds: new Set<string>(),
            selectionAnchor: null,
            width: terminalWidth,
            isHeaderFocused: false,
        },
        logPanel: {
            selectedLogIndex: 0,
            width: terminalWidth,
        },
        footer: {
            height: 2,
        },
        layout: initLayout(terminalHeight),
        prompt: {},
        secondaryPanel: {
            subTab: "metadataSources",
            selectedRowIndex: 0,
            scrollOffset: 0,
            sourcesPanel: {
                cursor: { type: "compiled" },
                showDiscoverySources: false,
                innerFocus: "list",
                selectedFieldIndex: 0,
            },
        },
        modal: {
            type: null,
        },
        wizardConfig: null,
        wizardOnDisable: null,
        isEditingField: false,
    }));

    // What extensions read as "the selection" (P34): kept in a ref, so publishing it never causes a render.
    const selectionRef = useRef<() => string[]>(() => []);
    const { selectedTaskIds: selectedIdsNow, selectedTaskIndex: cursorNow } = focusState.taskList;
    useEffect(() => {
        selectionRef.current = () => {
            const ids = [...selectedIdsNow];
            if (ids.length > 0) return ids;
            const atCursor = taskIds[cursorNow];
            return atCursor ? [atCursor] : [];
        };
    }, [selectedIdsNow, cursorNow, taskIds]);
    useEffect(() => taskSelectionBridge.publish(() => selectionRef.current()), []);

    // Keep the selected column in range when the column set shrinks (e.g. switching
    // Metadata→Download view drops the metadata/discovery columns). Without this the
    // index points past the new set — no column is highlighted, and consumers that
    // look it up (the contextual action bar) would read an undefined column. Adjust
    // during render (React's "derive state on prop change" pattern) so it's corrected
    // before paint, with no missing-highlight flash.
    const [prevColumnCount, setPrevColumnCount] = useState(taskColumnCount);
    if (prevColumnCount !== taskColumnCount) {
        setPrevColumnCount(taskColumnCount);
        const maxCol = taskColumnCount - 1;
        if (taskColumnCount > 0 && focusState.taskList.selectedColumnIndex > maxCol) {
            setFocusState((prev) => ({ ...prev, taskList: { ...prev.taskList, selectedColumnIndex: maxCol } }));
        }
    }

    // Same pattern for the task set: after a delete/archive the cursor may point past the end
    // (no row highlighted, no contextual actions, ArrowDown dead) and the multi-selection may
    // hold ids of tasks that are gone.
    const [prevTaskIds, setPrevTaskIds] = useState(taskIds);
    if (prevTaskIds !== taskIds) {
        setPrevTaskIds(taskIds);
        const reconciled = reconcileTaskSelection(focusState.taskList, taskIds);
        if (reconciled !== focusState.taskList) setFocusState((prev) => ({ ...prev, taskList: reconciled }));
        // A task action may ask for the cursor to follow a new row (a group just made).
        // (Only peeked here: the request is consumed by the effect below, once this render is committed.)
        const cursorAt = taskCursorBridge.peek(taskIds);
        if (cursorAt !== undefined) {
            setFocusState((prev) => ({
                ...prev,
                taskList: {
                    ...prev.taskList,
                    selectedTaskIndex: cursorAt,
                    isHeaderFocused: false,
                    selectionAnchor: null,
                },
            }));
        }
    }

    // The render above only looked at a cursor request; it is served (and dropped) once that render is committed.
    useEffect(() => {
        taskCursorBridge.take(taskIds);
    }, [taskIds]);

    const switchWindow = useCallback((window: FocusableWindow) => {
        // Already there: keep `previousWindow`, or a later switchBack would "return" to the same window.
        setFocusState((prev) =>
            prev.activeWindow === window
                ? prev
                : { ...prev, previousWindow: prev.activeWindow, activeWindow: window, returningFromWindow: undefined }
        );
    }, []);

    const switchBack = useCallback(() => {
        setFocusState((prev) => {
            const from = prev.activeWindow;
            if (!prev.previousWindow || prev.previousWindow === "prompt")
                return {
                    ...prev,
                    activeWindow: "toolbar",
                    previousWindow: undefined,
                    returningFromWindow: from,
                    toolbar: { ...prev.toolbar, selectedButtonIndex: 0 },
                };
            return { ...prev, activeWindow: prev.previousWindow, previousWindow: undefined, returningFromWindow: from };
        });
    }, []);

    const handleTabPress = useCallback(() => {
        setFocusState((prev) => {
            // The toolbar is deliberately not in the cycle — it's reached by clicking it,
            // double-pressing Esc, or pressing Up on the task list header, so Tab flips straight between the two working panels
            // (and from the toolbar lands on the task list).
            const windows: FocusableWindow[] = ["taskList", "secondaryPanel"];
            const currentIndex = windows.indexOf(prev.activeWindow);
            const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % windows.length;
            const nextWindow = windows[nextIndex];
            return {
                ...prev,
                activeWindow: nextWindow,
                taskList: nextWindow === "taskList" ? { ...prev.taskList, isHeaderFocused: false } : prev.taskList,
            };
        });
    }, []);

    const resizePanels = useCallback((direction: "grow" | "shrink") => {
        const delta = direction === "grow" ? 2 : -2;
        setManualTaskListHeight((prev) => prev + delta);
    }, []);

    const setPrimaryMode = useCallback(
        (mode: PrimaryMode) => {
            onPrimaryModeChange(mode);
            setFocusState((prev) => {
                const currentSubTab = prev.secondaryPanel.subTab;
                // Each view has its own tab below; Logs stays Logs.
                const newSubTab: SecondaryTab =
                    currentSubTab === "logs"
                        ? "logs"
                        : mode === "metadata"
                          ? "metadataSources"
                          : mode === "stems"
                            ? "stems"
                            : "downloadSources";
                return {
                    ...prev,
                    secondaryPanel: {
                        ...prev.secondaryPanel,
                        subTab: newSubTab,
                    },
                };
            });
        },
        [onPrimaryModeChange]
    );

    const setSecondaryTab = useCallback((tab: SecondaryTab) => {
        setFocusState((prev) => ({
            ...prev,
            secondaryPanel: {
                ...prev.secondaryPanel,
                subTab: tab,
            },
        }));
    }, []);

    const moveToolbarSelection = useCallback(
        (direction: "left" | "right" | "down") => {
            setFocusState((prev) => {
                if (direction === "down") {
                    return {
                        ...prev,
                        activeWindow: "taskList",
                        taskList: { ...prev.taskList, isHeaderFocused: true },
                    };
                }
                const newIndex =
                    direction === "left"
                        ? Math.max(0, prev.toolbar.selectedButtonIndex - 1)
                        : Math.min(toolbarButtonCount - 1, prev.toolbar.selectedButtonIndex + 1);
                return {
                    ...prev,
                    toolbar: { ...prev.toolbar, selectedButtonIndex: newIndex },
                };
            });
        },
        [toolbarButtonCount]
    );

    /** Pointer equivalent of arrowing onto a toolbar button. */
    const selectToolbarButton = useCallback((index: number) => {
        setFocusState((prev) => ({
            ...prev,
            activeWindow: "toolbar",
            toolbar: { ...prev.toolbar, selectedButtonIndex: index },
        }));
    }, []);

    const moveTaskSelection = useCallback(
        (direction: "up" | "down" | "left" | "right") => {
            setFocusState((prevState) => {
                // A plain move ends any range selection in progress.
                const prev =
                    prevState.taskList.selectionAnchor === null
                        ? prevState
                        : { ...prevState, taskList: { ...prevState.taskList, selectionAnchor: null } };
                if (direction === "up" || direction === "down") {
                    if (direction === "up") {
                        // Up from the header goes on to the toolbar (the mirror of Down from it).
                        if (prev.taskList.isHeaderFocused) {
                            return {
                                ...prev,
                                previousWindow: prev.activeWindow,
                                activeWindow: "toolbar",
                                returningFromWindow: undefined,
                            };
                        }
                        if (prev.taskList.selectedTaskIndex === 0) {
                            return { ...prev, taskList: { ...prev.taskList, isHeaderFocused: true } };
                        }
                        return {
                            ...prev,
                            taskList: { ...prev.taskList, selectedTaskIndex: prev.taskList.selectedTaskIndex - 1 },
                        };
                    } else {
                        if (prev.taskList.isHeaderFocused) {
                            if (taskCount === 0) return prev;
                            return {
                                ...prev,
                                taskList: { ...prev.taskList, isHeaderFocused: false, selectedTaskIndex: 0 },
                            };
                        }
                        const newIndex = prev.taskList.selectedTaskIndex + 1;
                        if (newIndex >= taskCount) return prev;
                        return { ...prev, taskList: { ...prev.taskList, selectedTaskIndex: newIndex } };
                    }
                } else {
                    const newColumnIndex =
                        direction === "left"
                            ? Math.max(0, prev.taskList.selectedColumnIndex - 1)
                            : Math.min(taskColumnCount - 1, prev.taskList.selectedColumnIndex + 1);
                    return {
                        ...prev,
                        taskList: { ...prev.taskList, selectedColumnIndex: newColumnIndex },
                    };
                }
            });
        },
        [taskCount, taskColumnCount]
    );

    /** Pointer equivalent of arrow-navigating to a cell: focus the task list and select it. */
    const focusTaskListCell = useCallback(
        (row: number | "header", column: number) => {
            setFocusState((prev) => {
                if (row !== "header" && taskCount === 0) return prev;
                return {
                    ...prev,
                    activeWindow: "taskList",
                    taskList: {
                        ...prev.taskList,
                        selectionAnchor: null,
                        isHeaderFocused: row === "header",
                        selectedTaskIndex:
                            row === "header"
                                ? prev.taskList.selectedTaskIndex
                                : Math.max(0, Math.min(taskCount - 1, row)),
                        selectedColumnIndex: Math.max(0, Math.min(taskColumnCount - 1, column)),
                    },
                };
            });
        },
        [taskCount, taskColumnCount]
    );

    /**
     * Mouse-wheel scroll: moves the selection, clamped (never leaves the list like arrow-up does).
     * Focus stays where it is, so you can wheel through tasks while the secondary panel
     * keeps the keyboard (e.g. Space to play each track) — unlike a click, which focuses the list.
     */
    const scrollTaskList = useCallback(
        (delta: number) => {
            setFocusState((prev) => {
                if (taskCount === 0) return prev;
                // Updater form, so several wheel events delivered in one stdin chunk accumulate.
                const next = Math.max(0, Math.min(taskCount - 1, prev.taskList.selectedTaskIndex + delta));
                // The header cursor only exists while the list itself is focused.
                const isHeaderFocused = prev.activeWindow === "taskList" ? false : prev.taskList.isHeaderFocused;
                return { ...prev, taskList: { ...prev.taskList, isHeaderFocused, selectedTaskIndex: next } };
            });
        },
        [taskCount]
    );

    const toggleTaskSelection = useCallback((taskId: string) => {
        setFocusState((prev) => {
            const newSet = new Set(prev.taskList.selectedTaskIds);
            if (newSet.has(taskId)) {
                newSet.delete(taskId);
            } else {
                newSet.add(taskId);
            }
            return { ...prev, taskList: { ...prev.taskList, selectedTaskIds: newSet, selectionAnchor: null } };
        });
    }, []);

    /**
     * Ctrl+Shift range selection: selects every task between the anchor (where the range began —
     * the cursor at the first press) and `target`, on top of whatever was selected before. The
     * cursor follows the target. `target` is a row index (click) or a one-row step (keyboard).
     */
    const selectTaskRange = useCallback(
        (target: number | "up" | "down", taskIds: string[], column?: number) => {
            setFocusState((prev) => {
                if (taskIds.length === 0) return prev;
                const { selectedTaskIndex, selectedTaskIds } = prev.taskList;
                const anchor = prev.taskList.selectionAnchor ?? { index: selectedTaskIndex, base: selectedTaskIds };
                const toIndex = typeof target === "number" ? target : selectedTaskIndex + (target === "up" ? -1 : 1);
                const to = Math.max(0, Math.min(taskIds.length - 1, toIndex));
                const ids = new Set(anchor.base);
                for (let i = Math.min(anchor.index, to); i <= Math.max(anchor.index, to); i++) ids.add(taskIds[i]);
                return {
                    ...prev,
                    activeWindow: "taskList",
                    taskList: {
                        ...prev.taskList,
                        isHeaderFocused: false,
                        selectedTaskIndex: to,
                        selectedColumnIndex:
                            column === undefined
                                ? prev.taskList.selectedColumnIndex
                                : Math.max(0, Math.min(taskColumnCount - 1, column)),
                        selectedTaskIds: ids,
                        selectionAnchor: anchor,
                    },
                };
            });
        },
        [taskColumnCount]
    );

    const selectAllTasks = useCallback((taskIds: string[]) => {
        setFocusState((prev) => {
            const currentIds = prev.taskList.selectedTaskIds;
            const allSelected = taskIds.length > 0 && taskIds.every((id) => currentIds.has(id));
            const newSet = allSelected ? new Set<string>() : new Set(taskIds);
            return { ...prev, taskList: { ...prev.taskList, selectedTaskIds: newSet, selectionAnchor: null } };
        });
    }, []);

    const clearSelection = useCallback(() => {
        setFocusState((prev) => ({
            ...prev,
            taskList: { ...prev.taskList, selectedTaskIds: new Set<string>(), selectionAnchor: null },
        }));
    }, []);

    const setCursor = useCallback((cursor: Updater<CursorPosition>) => {
        setFocusState((prev) => ({
            ...prev,
            secondaryPanel: {
                ...prev.secondaryPanel,
                sourcesPanel: {
                    ...prev.secondaryPanel.sourcesPanel,
                    cursor: typeof cursor === "function" ? cursor(prev.secondaryPanel.sourcesPanel.cursor) : cursor,
                },
            },
        }));
    }, []);

    const setShowDiscoverySources = useCallback((show: boolean) => {
        setFocusState((prev) => ({
            ...prev,
            secondaryPanel: {
                ...prev.secondaryPanel,
                sourcesPanel: { ...prev.secondaryPanel.sourcesPanel, showDiscoverySources: show },
            },
        }));
    }, []);

    const setSourcesInnerFocus = useCallback((focus: "list" | "detail") => {
        setFocusState((prev) => ({
            ...prev,
            secondaryPanel: {
                ...prev.secondaryPanel,
                sourcesPanel: { ...prev.secondaryPanel.sourcesPanel, innerFocus: focus },
            },
        }));
    }, []);

    const setSourceDetailFieldIndex = useCallback((index: Updater<number>) => {
        setFocusState((prev) => ({
            ...prev,
            secondaryPanel: {
                ...prev.secondaryPanel,
                sourcesPanel: {
                    ...prev.secondaryPanel.sourcesPanel,
                    selectedFieldIndex:
                        typeof index === "function"
                            ? index(prev.secondaryPanel.sourcesPanel.selectedFieldIndex)
                            : index,
                },
            },
        }));
    }, []);

    /** Pointer equivalent of Tab-ing to the secondary panel and arrowing to its list or detail pane. */
    const focusSourcesPane = useCallback((pane: "list" | "detail") => {
        setFocusState((prev) => ({
            ...prev,
            activeWindow: "secondaryPanel",
            secondaryPanel: {
                ...prev.secondaryPanel,
                sourcesPanel: { ...prev.secondaryPanel.sourcesPanel, innerFocus: pane },
            },
        }));
    }, []);

    const setIsEditingField = useCallback((editing: boolean) => {
        setFocusState((prev) => ({ ...prev, isEditingField: editing }));
    }, []);

    const openUpdateModal = useCallback(() => {
        setFocusState((prev) => ({
            ...prev,
            previousWindow: prev.activeWindow,
            activeWindow: "updateModal",
            returningFromWindow: undefined,
        }));
    }, []);

    const openWizard = useCallback((config: SetupWizardConfig, onDisable?: () => void) => {
        setFocusState((prev) => ({
            ...prev,
            wizardConfig: config,
            wizardOnDisable: onDisable ?? null,
            previousWindow: prev.activeWindow,
            activeWindow: "setupWizardModal",
            returningFromWindow: undefined,
        }));
    }, []);

    // Memoize the width-derived slices so their identity is stable across renders
    // that don't touch them. This is what lets the split FocusContext slices
    // (see FocusContext.tsx) avoid re-rendering chrome consumers on task scroll.
    const taskListSlice = useMemo(
        () => ({ ...focusState.taskList, width: terminalWidth }),
        [focusState.taskList, terminalWidth]
    );
    const logPanelSlice = useMemo(
        () => ({ ...focusState.logPanel, width: terminalWidth }),
        [focusState.logPanel, terminalWidth]
    );
    // Inject the lifted primaryMode so consumers keep reading it from the slice.
    const secondaryPanelSlice = useMemo(
        () => ({ ...focusState.secondaryPanel, primaryMode }),
        [focusState.secondaryPanel, primaryMode]
    );
    const derivedFocusState: FocusState = useMemo(
        () => ({
            ...focusState,
            layout,
            taskList: taskListSlice,
            logPanel: logPanelSlice,
            secondaryPanel: secondaryPanelSlice,
        }),
        [focusState, layout, taskListSlice, logPanelSlice, secondaryPanelSlice]
    );

    return {
        focusState: derivedFocusState,
        switchWindow,
        switchBack,
        handleTabPress,
        resizePanels,
        setPrimaryMode,
        setSecondaryTab,
        moveToolbarSelection,
        selectToolbarButton,
        moveTaskSelection,
        focusTaskListCell,
        scrollTaskList,
        toggleTaskSelection,
        selectTaskRange,
        selectAllTasks,
        clearSelection,
        setCursor,
        setShowDiscoverySources,
        setSourcesInnerFocus,
        focusSourcesPane,
        setDetailFieldIndex: setSourceDetailFieldIndex,
        setIsEditingField,
        openWizard,
        openUpdateModal,
    };
};
