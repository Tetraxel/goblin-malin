/** Cells of the slider's track: with 21, each one is a step of 5 %. */
export const VOLUME_TRACK_WIDTH = 21;

/** The level a cell of the track stands for; a cell past an end gives that end. */
export function volumeAtCell(cell: number): number {
    const last = VOLUME_TRACK_WIDTH - 1;
    return (Math.min(last, Math.max(0, cell)) / last) * 100;
}

/** The cell the knob sits on. */
export function knobCell(level: number): number {
    return Math.round((level / 100) * (VOLUME_TRACK_WIDTH - 1));
}
