import type { RoomViewpoint } from "../../types/investigationRoom";
import { LIGHTING_PRESETS } from "./lightingConfig";
import { RoomAmbientLighting } from "./RoomAmbientLighting";
import { TablePendantLight } from "./TablePendantLight";
import { BoardPendantLights } from "./BoardPendantLights";

interface CinematicLightingControllerProps {
  viewMode: RoomViewpoint;
  boardWidth?: number;
}

export function CinematicLightingController({
  viewMode,
  boardWidth = 3.6,
}: CinematicLightingControllerProps) {
  const preset = LIGHTING_PRESETS[viewMode];

  return (
    <group name="cinematic-lighting-rig">
      <RoomAmbientLighting
        hemisphereIntensity={preset.hemisphereIntensity}
        ambientIntensity={preset.ambientIntensity}
        fillIntensity={preset.fillIntensity}
      />
      <TablePendantLight
        intensity={preset.tableIntensity}
        bulbEmissive={preset.bulbEmissive}
      />
      <BoardPendantLights
        boardWidth={boardWidth}
        centerIntensity={preset.boardCenterIntensity}
        sideIntensity={preset.boardSideIntensity}
        bulbEmissive={preset.bulbEmissive}
      />
    </group>
  );
}
