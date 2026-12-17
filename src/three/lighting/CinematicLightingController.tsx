import type { RoomViewpoint } from "../../types/investigationRoom";
import { LIGHTING_PRESETS } from "./lightingConfig";
import { RoomAmbientLighting } from "./RoomAmbientLighting";
import { TablePendantLight } from "./TablePendantLight";
import { BoardPendantLights } from "./BoardPendantLights";

interface CinematicLightingControllerProps {
  viewMode: RoomViewpoint;
}

export function CinematicLightingController({
  viewMode,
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
        centerIntensity={preset.boardCenterIntensity}
        sideIntensity={preset.boardSideIntensity}
        bulbEmissive={preset.bulbEmissive}
      />
    </group>
  );
}
