import type { RoomViewpoint } from "../../types/investigationRoom";

export interface LightingPreset {
  tableIntensity: number;
  boardCenterIntensity: number;
  boardSideIntensity: number;
  hemisphereIntensity: number;
  ambientIntensity: number;
  fillIntensity: number;
  bulbEmissive: number;
}

export const LIGHTING_COLORS = {
  /** ~2900K warm amber for the main wooden table pendant */
  tableAmber: "#ffcf8b",
  /** ~3400K warm neutral for the 3 green board pendants */
  boardWarmNeutral: "#ffe8c4",
  /** Subtle desk lamp accent */
  deskLampAmber: "#fbbf24",
  /** Cool-slate room sky fill & dark warm floor bounce */
  roomSky: "#2f3b4d",
  roomGround: "#18130f",
  wallFill: "#64748b",
} as const;

export const LIGHTING_PRESETS: Record<RoomViewpoint, LightingPreset> = {
  room: {
    tableIntensity: 24,
    boardCenterIntensity: 10.5,
    boardSideIntensity: 8.5,
    hemisphereIntensity: 0.44,
    ambientIntensity: 0.14,
    fillIntensity: 0.22,
    bulbEmissive: 2.2,
  },
  table: {
    tableIntensity: 32,
    boardCenterIntensity: 7.2,
    boardSideIntensity: 6.0,
    hemisphereIntensity: 0.4,
    ambientIntensity: 0.13,
    fillIntensity: 0.18,
    bulbEmissive: 2.45,
  },
  board: {
    tableIntensity: 14,
    boardCenterIntensity: 13.5,
    boardSideIntensity: 13.0,
    hemisphereIntensity: 0.78,
    ambientIntensity: 0.56,
    fillIntensity: 0.58,
    bulbEmissive: 2.35,
  },
  evidence: {
    tableIntensity: 12,
    boardCenterIntensity: 14.5,
    boardSideIntensity: 13.5,
    hemisphereIntensity: 0.74,
    ambientIntensity: 0.52,
    fillIntensity: 0.54,
    bulbEmissive: 2.4,
  },
};
