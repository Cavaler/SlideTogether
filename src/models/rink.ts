export type RinkPreset = "nhl" | "iihf";

export interface RinkCircle {
  id: string;
  x: number;
  y: number;
  radius: number;
}

export interface RinkDefinition {
  id: RinkPreset;
  label: string;
  length: number;
  width: number;
  cornerRadius: number;
  blueLinePositions: [number, number];
  redSideLinePositions: [number, number];
  circles: RinkCircle[];
}

const feetToMeters = (feet: number) => feet * 0.3048;

export const RINK_DEFINITIONS: Record<RinkPreset, RinkDefinition> = {
  nhl: {
    id: "nhl",
    label: "NHL · 200 × 85 ft",
    length: feetToMeters(200),
    width: feetToMeters(85),
    cornerRadius: feetToMeters(28),
    blueLinePositions: [-feetToMeters(25), feetToMeters(25)],
    redSideLinePositions: [-feetToMeters(89), feetToMeters(89)],
    circles: [
      { id: "center", x: 0, y: 0, radius: feetToMeters(15) },
      {
        id: "faceoff-left-top",
        x: -feetToMeters(69),
        y: feetToMeters(22),
        radius: feetToMeters(15),
      },
      {
        id: "faceoff-left-bottom",
        x: -feetToMeters(69),
        y: -feetToMeters(22),
        radius: feetToMeters(15),
      },
      {
        id: "faceoff-right-top",
        x: feetToMeters(69),
        y: feetToMeters(22),
        radius: feetToMeters(15),
      },
      {
        id: "faceoff-right-bottom",
        x: feetToMeters(69),
        y: -feetToMeters(22),
        radius: feetToMeters(15),
      },
    ],
  },
  iihf: {
    id: "iihf",
    label: "IIHF · 60 × 30 m",
    length: 60,
    width: 30,
    cornerRadius: 8.5,
    blueLinePositions: [-7.2, 7.2],
    redSideLinePositions: [-26, 26],
    circles: [
      { id: "center", x: 0, y: 0, radius: 4.5 },
      { id: "faceoff-left-top", x: -20, y: 8, radius: 4.5 },
      { id: "faceoff-left-bottom", x: -20, y: -8, radius: 4.5 },
      { id: "faceoff-right-top", x: 20, y: 8, radius: 4.5 },
      { id: "faceoff-right-bottom", x: 20, y: -8, radius: 4.5 },
    ],
  },
};
