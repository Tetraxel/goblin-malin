import { type IRecordingMatch, type IReleaseGroupMatch, type IRelease } from "musicbrainz-api";
import { type MusicBrainzIdentity } from "./musicbrainz/types";

//----------------------//
//     MUSICBRAINZ      //
//----------------------//

export type MusicBrainzReleaseGroup = IReleaseGroupMatch;
export type MusicBrainzRelease = IRelease;
export type MusicBrainzRecording = IRecordingMatch;

//----------------------//
//         BASE         //
//----------------------//

// Standard Track type definition
export interface BaseTrack {
    id: string;
    isrc?: string;
    trackName: string;
    duration?: number; // ms
    trackNumber?: number;
    url: string;
    uri?: string;
    artists: StandardArtist[];
    album?: StandardAlbum;
    linksByPlatform?: Partial<Record<Platform, string>>;
    localRelativePath?: string;
    musicBrainzRecording?: MusicBrainzRecording;
}

export type StandardTrack = BaseTrack;

export interface StandardArtist {
    id?: string;
    type: "artist";
    name: string;
    url?: string;
    uri?: string;
}

export interface StandardAlbum {
    id: string;
    albumType?: string;
    albumName: string;
    totalTracks?: number;
    releaseDate?: string;
    url: string;
    uri: string;
    artists?: StandardArtist[];
    /** UPC / EAN, when the provider gave it with the track (most only give it on the full album: see `getAlbumDetails`). */
    barcode?: string;
}

//----------------------//
//    RAW USER INPUT    //
//----------------------//

export type UrlInput = {
    type: "url";
    url: string; // track, album, playlist
};

export type UserInput = UrlInput;

//----------------------//
//       METADATA       //
//----------------------//

export type Platform =
    | "musicBrainz"
    | "spotify"
    | "itunes"
    | "appleMusic"
    | "youtube"
    | "youtubeMusic"
    | "google"
    | "googleStore"
    | "pandora"
    | "deezer"
    | "tidal"
    | "amazonStore"
    | "amazonMusic"
    | "soundcloud"
    | "napster"
    | "yandex"
    | "spinrilla"
    | "audius"
    | "audiomack"
    | "anghami"
    | "boomplay"
    | "bandcamp";

export type APIProvider =
    | "musicBrainz"
    | "spotify"
    | "itunes"
    | "youtube"
    | "google"
    | "pandora"
    | "deezer"
    | "tidal"
    | "amazon"
    | "soundcloud"
    | "napster"
    | "yandex"
    | "spinrilla"
    | "audius"
    | "audiomack"
    | "anghami"
    | "boomplay"
    | "bandcamp"
    | "songlink"
    | "claude"
    | "spotifyUrlInfo";

export type TrackUri<PlatformString extends string = string> = `${Uppercase<PlatformString>}::TRACK::${string}`;

// Structured, round-trippable form of a track URI. Stored on a task at import time
// for handy field access; serialize to/from the canonical "PLATFORM::TRACK::ID"
// string via formatTrackUri()/parseTrackUri() (utils/trackUri.ts).
export type TrackUriParts = {
    platform: Platform; // exact casing, e.g. "spotify", "youtubeMusic"
    type: "track";
    id: string; // platform-specific id
};

export type BaseTrackMetadata = {
    id: string; // "4rye8ZgoRgbQPfgBqxjfqG"
    isrc?: string; // "FRT092400049"
    trackName: string;
    duration?: number; // in milliseconds
    trackNumber?: number;
    url: string;
    uri?: TrackUri; // "SPOTIFY::TRACK::4rye8ZgoRgbQPfgBqxjfqG"
    nativeAppUriDesktop?: string; // "spotify:track:4rye8ZgoRgbQPfgBqxjfqG"
    nativeAppUriMobile?: string;
    /**
     * Published by anyone, not a release a label delivered to the platform: a YouTube video, a SoundCloud upload. Often
     * the only place a remix exists, and also where re-uploads and wrong versions are. Absent for a catalogue track.
     */
    isUpload?: boolean;
    artists: StandardArtist[];
    album?: StandardAlbum;
    platform: Platform;
    apiProvider: APIProvider;
    // If set and different from apiProvider, this metadata was fetched by the indicated service
    // (e.g. Songlink discovered the track, real enrichment not yet done)
    fetchedBy?: APIProvider;
    fetchedAt: Date;
    type: "track";
    bpm?: number;
    key?: string;
    genres?: string[];
};

export type MusicBrainzTrackMetadata = BaseTrackMetadata & {
    platform: "musicBrainz";
    apiProvider: "musicBrainz";
    uri: TrackUri<"musicBrainz">; // "MUSICBRAINZ::TRACK::4rye8ZgoRgbQPfgBqxjfqG"
    musicBrainzRecording?: MusicBrainzRecording;
};

export type SpotifyTrackMetadata = BaseTrackMetadata & {
    platform: "spotify";
    apiProvider: "spotify";
    uri: TrackUri<"spotify">; // "SPOTIFY::TRACK::4rye8ZgoRgbQPfgBqxjfqG"
};

export type DeezerTrackMetadata = BaseTrackMetadata & {
    platform: "deezer";
    apiProvider: "deezer";
    uri: TrackUri<"deezer">; // "DEEZER::TRACK::4rye8ZgoRgbQPfgBqxjfqG"
};

export type AppleMusicTrackMetadata = BaseTrackMetadata & {
    platform: "appleMusic";
    apiProvider: "itunes";
    uri: TrackUri<"appleMusic">; // "APPLEMUSIC::TRACK::697195787"
};

export type YoutubeTrackMetadata = BaseTrackMetadata & {
    platform: "youtube";
    apiProvider: "youtube";
    uri: TrackUri<"youtube">; // "YOUTUBE::TRACK::4rye8ZgoRgbQPfgBqxjfqG"
};

export type YoutubeMusicTrackMetadata = BaseTrackMetadata & {
    platform: "youtubeMusic";
    apiProvider: "youtube";
    uri: TrackUri<"youtubeMusic">; // "YOUTUBEMUSIC::TRACK::4rye8ZgoRgbQPfgBqxjfqG"
};

export type SoundcloudTrackMetadata = BaseTrackMetadata & {
    platform: "soundcloud";
    apiProvider: "soundcloud";
    uri: TrackUri<"soundcloud">; // "SOUNDCLOUD::TRACK::4rye8ZgoRgbQPfgBqxjfqG"
};

export type TidalTrackMetadata = BaseTrackMetadata & {
    platform: "tidal";
    apiProvider: "tidal";
    uri: TrackUri<"tidal">; // "TIDAL::TRACK::4rye8ZgoRgbQPfgBqxjfqG"
};

export type TrackMetadata =
    | MusicBrainzTrackMetadata
    | SpotifyTrackMetadata
    | DeezerTrackMetadata
    | AppleMusicTrackMetadata
    | YoutubeTrackMetadata
    | YoutubeMusicTrackMetadata
    | SoundcloudTrackMetadata
    | TidalTrackMetadata;

//----------------------//
//  SEARCH & DISCOVERY  //
//----------------------//

// Which fields of the source metadata were used to find a result
export type SearchKey =
    "url" | "isrc" | "trackName" | "artistName" | "trackName+artistName" | "trackName+artistName+isrc";

/** One input a provider was given to find something: the raw text of a search box, a URL, an ISRC… */
export type QueryField = {
    /** What the input is (e.g. "Search", "URL", "ISRC"). */
    label: string;
    /** Exactly what was sent, with no cleanup for display. */
    value: string;
};

/** One line of a confidence score: what was compared and the points it gave (negative for a penalty). */
export type ConfidencePart = {
    label: string;
    points: number;
    /** What was compared, when it helps to see why the points are what they are ("Flume ≠ Kai"). */
    detail?: string;
};

// One path that led to a given URI being discovered
export type DiscoverySource = {
    discoveredBy: string; // service key: "spotify", "songlink", "youtube"
    fromUri: string; // source URI used as input: "SPOTIFY::TRACK::abcd"
    searchKeys: SearchKey[]; // which fields drove this search
    /** Why the discoverer chose this result, in its own words (Claude, when its explanations are on). */
    explanation?: string;
    /** The same, as one short line written for the Metadata Sources panel (`explanation` is for the log). */
    summary?: string;
    /**
     * What the service was actually asked, one entry per input (the search text as sent, a URL, an ISRC), and what it
     * did with the answer. Not the metadata it was derived from: the real thing sent. Unset on sources saved before
     * this was recorded, and for a link the user pasted.
     */
    query?: QueryField[];
};

// One result within a platform group
export type MetadataResultState = {
    metadata: TrackMetadata;
    isPrimaryInput: boolean; // true only for the user's original URL input
    isFavorited: boolean; // max 1 per group
    isRejected: boolean;
    rank: number; // within-group ordering (lower = higher priority)
    /**
     * The user pasted this link onto the track by hand (see `TrackDownloadTask.userSources`). Kept across
     * re-discovery, like the primary input, and shown as "[USER]".
     */
    addedByUser?: boolean;
    confidence?: number; // 0–100 vs primary input metadata
    /** How `confidence` adds up (title, artist, duration…), as it was when the result was added. */
    confidenceParts?: ConfidencePart[];
    discoverySources: DiscoverySource[]; // empty for the primary input result
    fetchState?: "loading" | "error";
    fetchError?: string;
};

// A group of results for one platform
export type MetadataGroupState = {
    platform: Platform;
    serviceKey: string; // "spotify", "youtube"
    rank: number; // cross-group ordering (lower = higher priority)
    results: MetadataResultState[];
    /**
     * What became of the search for this platform, while the group has nothing (or not yet anything) to show:
     * `searching` (in flight, never saved: a loaded task is not searching), `skipped` (the user cut it short, or the
     * stage ended before it answered) or `failed` (the platform could not be asked). Unset = it ran and answered.
     */
    search?: "searching" | "skipped" | "failed";
};

// Return type for MetadataService.searchTrack
export type SearchTrackResult = {
    metadata: TrackMetadata;
    searchKeys: SearchKey[]; // which fields of the source metadata drove this search
    /** What the service was actually asked (see `DiscoverySource.query`). */
    query?: QueryField[];
};

export type DiscoveryAnchor = {
    state: "found" | "notFound" | "error";
    url?: string;
    id?: string;
    openUri?: string;
    /** Name of the app `openUri` opens (e.g. "MusicBrainz Picard"); defaults to the provider's label. */
    openLabel?: string;
    count?: number;
};

export type DiscoveryResult = {
    tracks: TrackMetadata[];
    anchor?: DiscoveryAnchor;
    // Which fields of the source metadata drove the lookup. Defaults to ["url"] (a lookup by the
    // source URL, like Songlink); a text-based lookup reports the fields it actually searched on.
    searchKeys?: SearchKey[];
    /** What the service was actually asked (see `DiscoverySource.query`); the same for every result it found. */
    query?: QueryField[];
    /** Why each result was chosen, by the result's uri — shown under the result's "found by" line. */
    explanations?: Record<string, string>;
    /** One short line per result (by uri) for the Metadata Sources panel. */
    summaries?: Record<string, string>;
};

export type MetadataOverrides = Partial<{
    trackName: string;
    artists: StandardArtist[];
    duration: number;
    isrc: string;
    album: StandardAlbum;
    year: number;
    trackNumber: number;
    bpm: number;
    key: string;
    genres: string[];
}>;

//----------------------//
//       DOWNLOAD       //
//----------------------//

export type DownloadProvider = "ytdlp" | "soulseek";

export type LocalFile = {
    state: "found" | "not_found";
    path: string;
    name: string;
    /** The downloaded file's real extension (no dot): "flac" / "mp3" from Soulseek, any audio format from yt-dlp. */
    extension: "flac" | "mp3" | "ogg" | "opus" | "m4a";
    sourceUrl?: string;
};

// How trustworthy a source's audio quality actually is, independent of its
// container. "lossy-transcode" means a lossless container (e.g. FLAC) wraps
// audio that was already lossy-compressed upstream (e.g. yt-dlp's FLAC is a
// re-encode of YouTube's Opus stream) — the container lies about quality.
export type Provenance = "lossless" | "lossy-transcode" | "lossy";

export type FileInfo = {
    format: "flac" | "mp3" | "ogg" | "opus" | "m4a";
    sizeBytes: number;
    durationMs: number;
    embeddedTags: Record<string, string | string[]>;
    /** Real codec probed from the file itself (e.g. "flac", "mp3", "opus"), independent of container. */
    codec?: string;
    /** Real bitrate probed from the file itself. */
    bitrateKbps?: number;
    provenance?: Provenance;
    /**
     * For "lossy-transcode" sources: the known original lossy codec upstream of
     * this file's container (e.g. "Opus" for yt-dlp). Not derivable by probing
     * the file itself — it's been genuinely re-encoded — so it's supplied by
     * the service that knows where the file actually came from.
     */
    sourceCodec?: string;
};

/**
 * The file a track was saved as: a record of a file in the user's library, kept on the task
 * (`TrackDownloadTask.savedFile`), not in `downloadSources`. The download rows are the candidates and are rebuilt
 * whenever the downloads are redone; this record is not, so it also says where the file came from.
 */
export type SavedFile = {
    path: string;
    /**
     * Where the app itself wrote the file. `path` follows the file when the user relocates it, this does not: a
     * `path` that differs from it is a file the user keeps (see `isRelocatedSavedFile`). Absent on files saved
     * before this was recorded, which count as the app's own.
     */
    writtenPath?: string;
    savedAt: Date;
    /** The download provider the file was made from. */
    provider: DownloadProvider;
    /** The metadata of the source it was made from (what its row showed). */
    track: TrackMetadata;
    /** Provider-specific origin detail of that source (e.g. the Soulseek peer). */
    providerDetail?: string;
    /** What the source's file was probed as when it was saved (the temporary download, before any conversion). */
    fileInfo?: FileInfo;
    /** The temporary download it was made from: how a download row is recognized as "the one that was saved". */
    downloadPath?: string;
    /**
     * Set when saving re-encoded the download into another format: the saved file's own extension and size,
     * since the source's `fileInfo` (the temporary download) no longer describes it. Absent when the file is
     * a plain copy, and on files saved before this was recorded.
     */
    converted?: { format: string; sizeBytes: number };
    /**
     * The metadata that was written into the file's tags when it was saved, as the strings the UI shows
     * ("—" for a missing one), keyed by compiled field. Absent when the file kept its own tags, and on
     * files saved before this was recorded.
     */
    tags?: Record<string, string>;
};

/**
 * Live details of an in-flight download, filled by whichever service runs it — every field is
 * optional so a service reports only what it knows. Dropped from the final "downloaded" source.
 */
export type DownloadProgressInfo = {
    /** Epoch ms when the download started; the UI derives "elapsed" from it. */
    startedAt: number;
    downloadedBytes?: number;
    totalBytes?: number;
    speedBytesPerSec?: number;
    etaSeconds?: number;
    /** The service's own output, newest last — plain messages, no logger prefixes. */
    log?: string[];
};

/** One input a download provider was given to find a source — e.g. the raw text of a search box, or a URL. */
export type DownloadQueryField = QueryField;

/** What a provider found for a row that is not downloaded (yet): the remote file, as listed by its search. */
export type SourceCandidate = {
    /** The remote file's name, as the provider reports it. */
    name: string;
    sizeBytes?: number;
    /** A short caveat worth showing next to the row (e.g. "queued": the peer has no free slot). */
    note?: string;
    /** What the provider says about the audio before it is downloaded (Soulseek peers announce some of it). */
    audio?: {
        durationMs?: number;
        bitrateKbps?: number;
        sampleRateHz?: number;
        bitDepth?: number;
    };
};

/**
 * A result a provider found but did not list as a row: just what's needed to turn it into one later
 * (see `TrackDownloadSource.moreCandidates`).
 */
export type HiddenCandidate = Pick<TrackDownloadSource, "providerDetail" | "candidate" | "retryPayload">;

export type TrackDownloadSource = {
    /**
     * "pending": queued, will still be attempted.
     * "skipped": a candidate a provider found and ranked but deliberately never
     *            attempted because an earlier, better-ranked one already succeeded
     *            (e.g. unattempted Soulseek candidates once one download wins).
     *            Terminal — distinct from "pending" precisely so the UI doesn't
     *            claim it's still queued or in progress.
     */
    state: "pending" | "searching" | "downloading" | "downloaded" | "failed" | "skipped";
    provider: DownloadProvider;
    track: TrackMetadata;
    localFile?: LocalFile;
    downloadedAt: Date;
    selected: boolean;
    isRejected?: boolean;
    /**
     * Who this row is, for as long as it exists: set when the row is made, kept by every update, never reused. Work
     * that outlives a change of the list (a transfer to cancel, a retry that writes its answer back) finds its row
     * by it, because a row's position shifts when another provider is retried or more results are shown.
     */
    rowKey?: string;
    fileInfo?: FileInfo;
    /**
     * Never set on a row of `downloadSources`. Only the stand-in row the UI builds from the task's `savedFile`
     * (see `savedFileAsSource`) carries it, so the saved file is shown with the same components as a download.
     * Sessions saved by older versions kept it on the row; loading them moves it to `TrackDownloadTask.savedFile`.
     */
    savedFile?: SavedFile;
    /** Download progress 0–100 while `state` is "downloading". */
    progress?: number;
    /** Speed / ETA / size / service output while downloading (and the output kept on failure). */
    progressInfo?: DownloadProgressInfo;
    /** Extra provider-specific origin detail (e.g. the Soulseek peer username this file came from). */
    providerDetail?: string;
    /**
     * What the provider was actually asked for to find this source, one entry per input it used (a
     * single search box, or several fields). Not the metadata it was derived from — the real thing sent.
     * Unset on sources saved before this was recorded.
     */
    query?: DownloadQueryField[];
    /**
     * Opaque, provider-specific data needed to retry this exact candidate on demand
     * (e.g. the Soulseek peer/file reference for a "skipped" or "failed" row) —
     * meaningless outside the `DownloadService` that produced it; pass back to that
     * same service's `retryCandidate()`.
     */
    retryPayload?: unknown;
    /** The remote file this row stands for, shown until a real file replaces it. */
    candidate?: SourceCandidate;
    /**
     * Results the provider found beyond the rows it listed, kept as light stubs (not full rows — each row
     * carries the whole track metadata). Set on the last listed row of a search; the UI shows a "show more"
     * row under it, and `DownloadTask.showMoreSources()` turns the next stubs into "skipped" rows.
     */
    moreCandidates?: HiddenCandidate[];
};

//----------------------//
//         TASK         //
//----------------------//

/** A track link the user added to a track by hand. */
export type UserSource = {
    /** The link as pasted (trimmed). */
    url: string;
    /** Its canonical "PLATFORM::TRACK::ID" — how it is told apart from the results it becomes. */
    uri: string;
    /** ISO date-time. */
    addedAt: string;
    /** The extension that added it, which may then remove it. Left out for a link the user added. */
    addedBy?: string;
};

//----------------------//
//        STEMS         //
//----------------------//

/**
 * The name of one part of a mix ("vocals", "drums", "bass", "other", "guitar"…), lower case. The model decides which
 * stems it makes; their labels and colours come from `stemKindRegistry` (`stems/stemKinds.ts`), never a component.
 */
export type StemKind = string;

/** One file a separation run wrote (in the temporary folder). */
export type StemFile = {
    kind: StemKind;
    path: string;
    /** `not_found` once the file disappeared from disk (see `missingLocalFiles.ts`). */
    state: "found" | "not_found";
    fileInfo?: FileInfo;
};

/** The file a separation was made from, and what it was when it was read (the "made from an older file" check). */
export type StemInput = {
    path: string;
    /** The track's saved file, or a download row (before the track was saved). */
    kind: "saved" | "download";
    /** Size and modification time of the file at the start of the run (`stemInputFingerprint`). */
    fingerprint: string;
};

/**
 * One separation of a track with one model. A run is found again by its `id`, never by its position. Runs are only
 * added and removed by the user (or by Claude, for the user): no pipeline step touches them.
 */
export type StemRun = {
    id: string;
    /** Registry key of the stem separation service (`stemServiceRegistry`). */
    provider: string;
    /** The model's file name, as the service knows it (`htdemucs_ft.yaml`). */
    model: string;
    /** The model's name for people ("Demucs v4: htdemucs_ft"), when it was known. */
    modelLabel?: string;
    /** "cuda" or "cpu": what the run asked for. */
    device?: string;
    input: StemInput;
    state: "queued" | "separating" | "done" | "failed" | "stopped";
    /** 0–1 of the current step; `progressText` says which step. */
    progress?: number;
    progressText?: string;
    error?: string;
    startedAt: Date;
    finishedAt?: Date;
    stems: StemFile[];
};

/** A stem saved into the library: like `SavedFile`, a record of the user's file, which no reset removes. */
export type SavedStem = {
    kind: StemKind;
    path: string;
    /** Where the app wrote it (`path` follows the file when the user relocates it, this does not). */
    writtenPath: string;
    savedAt: Date;
    /** The run it was made from, and its model (the run may have been deleted since). */
    runId: string;
    model: string;
    /** The track's file it follows (its saved file when it was saved): "name does not follow the track" compares it. */
    parentPath?: string;
    fileInfo?: FileInfo;
};

export type TrackDownloadTask = {
    kind: "track";
    state: "pending" | "running" | "finished" | "failed" | "stopped";
    /**
     * Structured uri set at import time from the recognized URL. Refined once primary
     * metadata is fetched. Both uri and recognizedServiceKey are set together, or both
     * absent (URL unrecognized → "Unknown").
     */
    uri?: TrackUriParts;
    /** Registry key of the metadata service that recognized the input URL (e.g. "spotify", "youtube"). */
    recognizedServiceKey?: string;
    /** Set when this track was created by a CollectionTask's expansion — the parent's task id. */
    parentTaskId?: string;
    primaryMetadataInProgress?: boolean;
    metadataDiscoveringInProgress?: boolean;
    /** Key of the last-resort discovery service (Claude) the user started on this track and that has not answered yet. */
    lastResortInProgress?: string;
    primaryMetadataFetched?: boolean;
    metadataDiscovered?: boolean;
    downloadsFetched?: boolean;
    toTag?: boolean;
    toDownload?: boolean;
    userInput: UserInput;
    metadataGroups: MetadataGroupState[];
    metadataOverride: MetadataOverrides;
    downloadSources: TrackDownloadSource[];
    /**
     * The file this track was saved as. Separate from `downloadSources` on purpose: restarting the task or
     * downloading again replaces every row there, but the file in the library — and what it was made from — stays.
     */
    savedFile?: SavedFile;
    /** Folder this track is saved to instead of the one from Settings. Unset = use the setting. */
    outputDirOverride?: string;
    /** File name this track is saved as instead of "Artist - Title"; its extension is replaced by the saved format's. */
    outputFilenameOverride?: string;
    /**
     * Whether saving writes the compiled metadata into the file's tags (adding the ones it lacks and
     * replacing the ones it has). `false` keeps the file's own tags. Unset means on.
     */
    overwriteTags?: boolean;
    /**
     * Whether the MusicBrainz ids go into the saved file's tags, for this track. Unset = what Settings → MusicBrainz
     * says (`SaveSettings.includeMusicBrainzTags`). Only matters while `overwriteTags` is on: with it off the file
     * keeps the tags it came with.
     */
    includeMusicBrainzTags?: boolean;
    discoveryAnchors?: Record<string, DiscoveryAnchor>;
    /**
     * Track links the user added by hand (the source the automatic search could not find). This is the durable copy:
     * no pipeline step ever clears it, and every rebuild of `metadataGroups` (restart, a stopped task started again,
     * re-discovery) puts each entry back. Like `userInput`, it is the user's data, not the pipeline's.
     */
    userSources?: UserSource[];
    /**
     * Which MusicBrainz release this track belongs to (P30): the verdict of the identity checks, the evidence,
     * and the user's decisions. Absent until the checks have run (or when they are switched off).
     */
    musicBrainzIdentity?: MusicBrainzIdentity;
    /**
     * Stem separations of this track (P33), oldest first. Never a pipeline stage: only the user (or Claude on their
     * request) adds or deletes a run; a restart, a re-run or a new download leaves them alone.
     */
    stemRuns?: StemRun[];
    /** The run the user picked for each stem (absent: the newest run that has that stem). User data. */
    stemPick?: Record<StemKind, string>;
    /** Stems saved into the library, by kind. User data, like `savedFile`: no reset removes them. */
    savedStems?: Record<StemKind, SavedStem>;
};

//----------------------//
//      COLLECTION      //
//----------------------//

export type CollectionLiveRefresh = {
    enabled: boolean;
    /** Last successful fetch. */
    lastFetchedAt?: Date;
    /** Last failed fetch (the next live refresh waits from here, not from `lastFetchedAt`). */
    lastAttemptAt?: Date;
    /** Consecutive failed live refreshes since the last success; each one doubles the wait. */
    failures?: number;
};

// A parent task for an album/playlist URL. Doesn't fetch track metadata itself —
// fetching (via CollectionTask.start()/refetch()) spawns real TrackDownloadTask
// children (tagged parentTaskId) into the same flat orchestrator queue.
//
// A "group" is the same thing made by hand (Ctrl+G): it has no link and nothing to fetch, its tracks already exist
// and are tagged with its id, and its `name` is the user's (an album's or playlist's is the platform's, replaced on
// every re-fetch). `userInput.url` is "" for a group.
export type CollectionDownloadTask = {
    kind: "collection";
    collectionKind: "album" | "playlist" | "group";
    state: "pending" | "running" | "finished" | "failed" | "stopped";
    userInput: UserInput;
    /** Registry key of the metadata service that recognized the input URL. */
    recognizedServiceKey?: string;
    name?: string;
    ownerName?: string;
    totalCount?: number;
    truncated?: boolean;
    /**
     * How many of the link's tracks were left out because the same track is already in the queue (alone, or in
     * another album or playlist): a track has one row, wherever it came from first. Shown in the status, so a list
     * of 50 that holds 47 rows says why.
     */
    alreadyQueued?: number;
    /** How many of the link's tracks the platform would not play here (region-blocked): left out, said in the status. */
    unavailable?: number;
    /** Ids of child TrackDownloadTasks created by this collection, in discovery order. */
    childTaskIds: string[];
    /** Hides childTaskIds rows in the task list when true. */
    collapsed?: boolean;
    /** Inherited by every child created from this point on (fresh expand or refetch). */
    toTag?: boolean;
    toDownload?: boolean;
    /** Playlists only — periodic re-fetch via liveRefreshScheduler. */
    live?: CollectionLiveRefresh;
    error?: string;
};

export type MusicDownloadTaskAttributes = TrackDownloadTask | CollectionDownloadTask;
