export type RinkPreset = "nhl" | "iihf";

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

export interface KeyPoint {
  id: string;
  timeMs: number;
  positions: Record<string, PerformerPosition>;
  groups: PerformerGroup[];
}

export interface PerformerGroup {
  id: string;
  performerIds: string[];
  startPosition: GroupPosition;
  endPosition: GroupPosition;
  endScaleX: number;
  endScaleY: number;
}

export interface MusicSegment {
  startMs: number;
  lengthMs: number;
  bpm: number;
}

export interface Program {
  name: string;
  rinkPreset: RinkPreset;
  performers: Performer[];
  keyPoints: KeyPoint[];
  musicSegments: MusicSegment[];
}
