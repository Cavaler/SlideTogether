import type { RinkPreset } from "./rink";

export type { RinkPreset } from "./rink";

export interface Performer {
  id: string;
  name: string;
  abbreviation: string;
  color: string;
}

export interface PerformerPosition {
  x: number;
  y: number;
  directionDegrees: number;
}

export interface GroupPosition {
  x: number;
  y: number;
  directionDegrees: number;
}

export type TransitionType =
  | "linear-cw"
  | "linear-ccw"
  | "arc-cw"
  | "arc-ccw";

export interface KeyPoint {
  id: string;
  timeMs: number;
  positions: Record<string, PerformerPosition>;
  performerTransitions: Record<string, TransitionType>;
  groups: PerformerGroup[];
}

export interface PerformerGroup {
  id: string;
  performerIds: string[];
  transitionType: TransitionType;
  startPosition: GroupPosition;
  endPosition: GroupPosition;
  endScaleX: number;
  endScaleY: number;
}

export interface MusicTempoSegment {
  startMs: number;
  bpm: number;
  barSize: number;
}

export interface MusicSegment {
  startMs: number;
  lengthMs: number;
  tempoSegments: MusicTempoSegment[];
  audioFile?: string;
  karaokeFile?: string;
}

export interface Program {
  name: string;
  rinkPreset: RinkPreset;
  performers: Performer[];
  keyPoints: KeyPoint[];
  musicSegments: MusicSegment[];
}
