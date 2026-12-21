import { useEffect, useMemo } from "react";
import { ContactShadows } from "@react-three/drei";
import * as THREE from "three";

interface DeskEnvironmentProps {
  isRoomView?: boolean;
  boardWidth?: number;
  hideWallBoard?: boolean;
  onClickTable?: () => void;
  onClickBoard?: () => void;
}

function createWoodMaps(baseHex = "#3d2415"): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colCanvas = document.createElement("canvas");
  const rghCanvas = document.createElement("canvas");
  const nrmCanvas = document.createElement("canvas");
  colCanvas.width = rghCanvas.width = nrmCanvas.width = size;
  colCanvas.height = rghCanvas.height = nrmCanvas.height = size;

  const col = colCanvas.getContext("2d");
  const rgh = rghCanvas.getContext("2d");
  const nrm = nrmCanvas.getContext("2d");

  if (col && rgh && nrm) {
    col.fillStyle = baseHex;
    col.fillRect(0, 0, size, size);
    rgh.fillStyle = "#b8b8b8";
    rgh.fillRect(0, 0, size, size);
    nrm.fillStyle = "rgb(128,128,255)";
    nrm.fillRect(0, 0, size, size);

    for (let i = 0; i < 140; i++) {
      const y = (i / 140) * size;
      const alpha = 0.04 + (i % 5) * 0.015;
      col.strokeStyle =
        i % 2 === 0 ? `rgba(18,9,3,${alpha})` : `rgba(116,74,40,${alpha})`;
      col.lineWidth = 1 + (i % 4);
      col.beginPath();
      col.moveTo(0, y);
      col.bezierCurveTo(
        170,
        y + Math.sin(i * 0.6) * 8,
        340,
        y - Math.cos(i * 0.6) * 8,
        size,
        y + (i % 3) * 2
      );
      col.stroke();

      rgh.strokeStyle =
        i % 2 === 0 ? "rgba(220,220,220,0.12)" : "rgba(130,130,130,0.12)";
      rgh.lineWidth = 1 + (i % 3);
      rgh.beginPath();
      rgh.moveTo(0, y);
      rgh.lineTo(size, y);
      rgh.stroke();

      nrm.strokeStyle =
        i % 2 === 0 ? "rgba(128,142,255,0.22)" : "rgba(128,114,255,0.22)";
      nrm.lineWidth = 1.5;
      nrm.beginPath();
      nrm.moveTo(0, y);
      nrm.lineTo(size, y);
      nrm.stroke();
    }

    // Minor surface wear scratches
    for (let s = 0; s < 20; s++) {
      col.fillStyle = "rgba(20,11,5,0.1)";
      col.fillRect((s * 79) % 470, (s * 43) % 480, 26, 2);
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  const roughnessMap = new THREE.CanvasTexture(rghCanvas);
  const normalMap = new THREE.CanvasTexture(nrmCanvas);
  for (const t of [map, roughnessMap, normalMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2, 1);
  }
  return { map, roughnessMap, normalMap };
}

function createConcreteMaps(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colCanvas = document.createElement("canvas");
  const nrmCanvas = document.createElement("canvas");
  colCanvas.width = nrmCanvas.width = size;
  colCanvas.height = nrmCanvas.height = size;
  const col = colCanvas.getContext("2d");
  const nrm = nrmCanvas.getContext("2d");

  if (col && nrm) {
    col.fillStyle = "#1e1f22";
    col.fillRect(0, 0, size, size);
    nrm.fillStyle = "rgb(128,128,255)";
    nrm.fillRect(0, 0, size, size);

    for (let i = 0; i < 1100; i++) {
      const x = (i * 97) % size;
      const y = (i * 53) % size;
      const s = 2 + (i % 4);
      col.fillStyle =
        i % 3 === 0 ? "rgba(255,255,255,0.02)" : "rgba(0,0,0,0.07)";
      col.fillRect(x, y, s, s);
      nrm.fillStyle =
        i % 2 === 0 ? "rgba(138,138,255,0.18)" : "rgba(118,118,255,0.18)";
      nrm.fillRect(x, y, s, s);
    }

    // Subtle concrete block seams
    col.strokeStyle = "rgba(0,0,0,0.22)";
    col.lineWidth = 2;
    for (let r = 0; r < 4; r++) {
      const y = r * 128;
      col.beginPath();
      col.moveTo(0, y);
      col.lineTo(size, y);
      col.stroke();
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  const normalMap = new THREE.CanvasTexture(nrmCanvas);
  for (const t of [map, normalMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(4, 2);
  }
  return { map, normalMap };
}

function createFeltMaps(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colCanvas = document.createElement("canvas");
  const nrmCanvas = document.createElement("canvas");
  colCanvas.width = nrmCanvas.width = size;
  colCanvas.height = nrmCanvas.height = size;
  const col = colCanvas.getContext("2d");
  const nrm = nrmCanvas.getContext("2d");

  if (col && nrm) {
    col.fillStyle = "#112c21";
    col.fillRect(0, 0, size, size);
    nrm.fillStyle = "rgb(128,128,255)";
    nrm.fillRect(0, 0, size, size);
    for (let i = 0; i < 1400; i++) {
      const x = (i * 61) % size;
      const y = (i * 37) % size;
      col.fillStyle =
        i % 2 === 0 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.08)";
      col.fillRect(x, y, 2, 2);
      nrm.fillStyle =
        i % 2 === 0 ? "rgba(140,140,255,0.22)" : "rgba(116,116,255,0.22)";
      nrm.fillRect(x, y, 2, 2);
    }
  }

  const map = new THREE.CanvasTexture(colCanvas);
  const normalMap = new THREE.CanvasTexture(nrmCanvas);
  for (const t of [map, normalMap]) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(5, 3);
  }
  return { map, normalMap };
}

export function DeskEnvironment({
  isRoomView = false,
  boardWidth = 3.6,
  hideWallBoard = false,
  onClickTable,
  onClickBoard,
}: DeskEnvironmentProps) {
  const safeBoardW = Math.max(3.6, boardWidth);
  const halfBoardW = safeBoardW / 2;
  const deskMaps = useMemo(() => createWoodMaps("#3d2415"), []);
  const frameMaps = useMemo(() => createWoodMaps("#4b2e1b"), []);
  const floorMaps = useMemo(() => createWoodMaps("#171311"), []);
  const concreteMaps = useMemo(() => createConcreteMaps(), []);
  const feltMaps = useMemo(() => createFeltMaps(), []);

  useEffect(() => {
    return () => {
      [
        deskMaps.map,
        deskMaps.roughnessMap,
        deskMaps.normalMap,
        frameMaps.map,
        frameMaps.roughnessMap,
        frameMaps.normalMap,
        floorMaps.map,
        floorMaps.roughnessMap,
        floorMaps.normalMap,
        concreteMaps.map,
        concreteMaps.normalMap,
        feltMaps.map,
        feltMaps.normalMap,
      ].forEach((t) => t.dispose());
    };
  }, [deskMaps, frameMaps, floorMaps, concreteMaps, feltMaps]);

  return (
    <group>
      {/* Foreground Wooden Investigation Table: 2.4m x 1.1m, top at y=0.78, 6cm thick */}
      <group>
        <mesh
          receiveShadow
          castShadow
          position={[0, 0.75, 0.7]}
          onClick={(e) => {
            if (!isRoomView || !onClickTable) return;
            e.stopPropagation();
            onClickTable();
          }}
          onPointerOver={(e) => {
            if (!isRoomView) return;
            e.stopPropagation();
            document.body.style.cursor = "pointer";
          }}
          onPointerOut={() => {
            if (isRoomView) document.body.style.cursor = "auto";
          }}
        >
          <boxGeometry args={[2.4, 0.06, 1.1]} />
          <meshPhysicalMaterial
            map={deskMaps.map}
            roughnessMap={deskMaps.roughnessMap}
            normalMap={deskMaps.normalMap}
            roughness={0.68}
            metalness={0.05}
            clearcoat={0.14}
            clearcoatRoughness={0.62}
          />
        </mesh>

        {/* Slightly Bevelled Apron / Trim Under Tabletop */}
        <mesh receiveShadow position={[0, 0.705, 0.7]}>
          <boxGeometry args={[2.32, 0.03, 1.02]} />
          <meshStandardMaterial map={deskMaps.map} roughness={0.78} />
        </mesh>

        {/* Dark Leather Desk Blotter */}
        <mesh
          receiveShadow
          position={[0, 0.782, 0.72]}
          onClick={(e) => {
            if (!isRoomView || !onClickTable) return;
            e.stopPropagation();
            onClickTable();
          }}
        >
          <boxGeometry args={[1.65, 0.004, 0.74]} />
          <meshStandardMaterial
            color="#151b23"
            roughness={0.92}
            metalness={0.03}
          />
        </mesh>

        {/* Four Detailed Wooden Legs (y = 0 to 0.72) */}
        {[
          [-1.08, 0.36, 0.24],
          [1.08, 0.36, 0.24],
          [-1.08, 0.36, 1.16],
          [1.08, 0.36, 1.16],
        ].map(([lx, ly, lz], idx) => (
          <group key={idx} position={[lx, ly, lz]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[0.075, 0.72, 0.075]} />
              <meshStandardMaterial map={deskMaps.map} roughness={0.76} />
            </mesh>
            <mesh position={[0, -0.34, 0]}>
              <boxGeometry args={[0.082, 0.04, 0.082]} />
              <meshStandardMaterial
                color="#6e5833"
                roughness={0.42}
                metalness={0.7}
              />
            </mesh>
          </group>
        ))}

        {/* Small Secondary Desk Lamp on Far-Left Corner */}
        <group position={[-1.02, 0.78, 0.28]}>
          <mesh castShadow position={[0, 0.015, 0]}>
            <cylinderGeometry args={[0.07, 0.08, 0.03, 14]} />
            <meshStandardMaterial
              color="#23262d"
              roughness={0.45}
              metalness={0.75}
            />
          </mesh>
          <mesh position={[0, 0.16, 0]}>
            <cylinderGeometry args={[0.01, 0.01, 0.28, 8]} />
            <meshStandardMaterial
              color="#78623a"
              roughness={0.35}
              metalness={0.8}
            />
          </mesh>
          <mesh position={[0.05, 0.29, 0.04]} rotation={[0.45, 0, -0.45]}>
            <coneGeometry args={[0.07, 0.09, 14, 1, true]} />
            <meshStandardMaterial
              color="#1f242c"
              roughness={0.45}
              metalness={0.7}
              side={THREE.DoubleSide}
            />
          </mesh>
          <pointLight
            position={[0.07, 0.25, 0.06]}
            intensity={0.45}
            distance={1.6}
            color="#fbbf24"
          />
        </group>
      </group>

      {/* Green Pinboard on Back Wall (when not owned by flippable GreenBoard3D) */}
      {!hideWallBoard && (
        <group
          position={[0, 1.75, -2.92]}
          onClick={(e) => {
            if (!isRoomView || !onClickBoard) return;
            e.stopPropagation();
            onClickBoard();
          }}
          onPointerOver={(e) => {
            if (!isRoomView) return;
            e.stopPropagation();
            document.body.style.cursor = "pointer";
          }}
          onPointerOut={() => {
            if (isRoomView) document.body.style.cursor = "auto";
          }}
        >
          <mesh receiveShadow>
            <boxGeometry args={[safeBoardW, 1.8, 0.04]} />
            <meshStandardMaterial
              map={feltMaps.map}
              normalMap={feltMaps.normalMap}
              roughness={0.94}
              metalness={0.02}
            />
          </mesh>

          {/* Wooden Frame with Real Depth (8 cm) */}
          <mesh castShadow receiveShadow position={[0, 0.935, 0.02]}>
            <boxGeometry args={[safeBoardW + 0.14, 0.07, 0.08]} />
            <meshStandardMaterial map={frameMaps.map} roughness={0.76} />
          </mesh>
          <mesh castShadow receiveShadow position={[0, -0.935, 0.03]}>
            <boxGeometry args={[safeBoardW + 0.14, 0.07, 0.1]} />
            <meshStandardMaterial map={frameMaps.map} roughness={0.76} />
          </mesh>
          <mesh castShadow receiveShadow position={[-(halfBoardW + 0.035), 0, 0.02]}>
            <boxGeometry args={[0.07, 1.8, 0.08]} />
            <meshStandardMaterial map={frameMaps.map} roughness={0.76} />
          </mesh>
          <mesh castShadow receiveShadow position={[halfBoardW + 0.035, 0, 0.02]}>
            <boxGeometry args={[0.07, 1.8, 0.08]} />
            <meshStandardMaterial map={frameMaps.map} roughness={0.76} />
          </mesh>
        </group>
      )}

      {/* Secondary Dim Police Office Props at the Sides */}
      {/* Filing Cabinet (Left Back Corner) */}
      <group position={[-3.25, 0, -2.4]}>
        <mesh castShadow receiveShadow position={[0, 0.68, 0]}>
          <boxGeometry args={[0.52, 1.36, 0.56]} />
          <meshStandardMaterial color="#1f242c" roughness={0.58} metalness={0.45} />
        </mesh>
        {[0.18, 0.5, 0.82, 1.14].map((dy, i) => (
          <mesh key={i} position={[0, dy, 0.285]}>
            <boxGeometry args={[0.46, 0.27, 0.015]} />
            <meshStandardMaterial color="#272e38" roughness={0.5} metalness={0.45} />
          </mesh>
        ))}
      </group>

      {/* Shelf with Paper Archive Boxes (Right Back Corner) */}
      <group position={[3.25, 0, -2.45]}>
        <mesh castShadow receiveShadow position={[0, 0.9, 0]}>
          <boxGeometry args={[0.95, 1.8, 0.4]} />
          <meshStandardMaterial color="#1a1d23" roughness={0.72} metalness={0.25} />
        </mesh>
        {[0.38, 0.92, 1.46].map((sy, i) => (
          <mesh key={i} position={[-0.18 + i * 0.14, sy, 0.04]}>
            <boxGeometry args={[0.32, 0.22, 0.34]} />
            <meshStandardMaterial color="#735d42" roughness={0.88} />
          </mesh>
        ))}
      </group>

      {/* Drawer Unit (Left Side) */}
      <group position={[-3.45, 0, 0.45]}>
        <mesh castShadow receiveShadow position={[0, 0.34, 0]}>
          <boxGeometry args={[0.46, 0.68, 0.54]} />
          <meshStandardMaterial color="#26211e" roughness={0.78} />
        </mesh>
      </group>

      {/* Office Chair behind/beside Table */}
      <group position={[0.78, 0, 1.55]} rotation={[0, -0.35, 0]}>
        <mesh castShadow receiveShadow position={[0, 0.46, 0]}>
          <boxGeometry args={[0.48, 0.07, 0.46]} />
          <meshStandardMaterial color="#171b21" roughness={0.8} />
        </mesh>
        <mesh
          castShadow
          receiveShadow
          position={[0, 0.76, 0.21]}
          rotation={[0.08, 0, 0]}
        >
          <boxGeometry args={[0.44, 0.54, 0.06]} />
          <meshStandardMaterial color="#171b21" roughness={0.8} />
        </mesh>
        <mesh position={[0, 0.23, 0]}>
          <cylinderGeometry args={[0.03, 0.035, 0.42, 10]} />
          <meshStandardMaterial color="#27272a" roughness={0.4} metalness={0.8} />
        </mesh>
        <mesh position={[0, 0.04, 0]}>
          <cylinderGeometry args={[0.26, 0.28, 0.04, 5]} />
          <meshStandardMaterial color="#27272a" roughness={0.4} metalness={0.8} />
        </mesh>
      </group>

      {/* Contact Shadows under Furniture */}
      <ContactShadows
        position={[0, 0.002, 0]}
        opacity={0.55}
        scale={9}
        blur={1.8}
        far={2.2}
        resolution={256}
      />

      {/* Room Shell: 8m wide x 6m deep x 3.2m high */}
      {/* Matte Dark Floor (y = 0) */}
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[8, 6]} />
        <meshStandardMaterial
          map={floorMaps.map}
          roughnessMap={floorMaps.roughnessMap}
          roughness={0.88}
        />
      </mesh>

      {/* Back Wall with Textured Concrete Section (z = -3) */}
      <mesh receiveShadow position={[0, 1.6, -3]}>
        <planeGeometry args={[8, 3.2]} />
        <meshStandardMaterial
          map={concreteMaps.map}
          normalMap={concreteMaps.normalMap}
          roughness={0.94}
        />
      </mesh>

      {/* Left & Right Charcoal Walls (x = -4, +4) */}
      <mesh
        receiveShadow
        rotation={[0, Math.PI / 2, 0]}
        position={[-4, 1.6, 0]}
      >
        <planeGeometry args={[6, 3.2]} />
        <meshStandardMaterial color="#1e1f22" roughness={0.95} />
      </mesh>
      <mesh
        receiveShadow
        rotation={[0, -Math.PI / 2, 0]}
        position={[4, 1.6, 0]}
      >
        <planeGeometry args={[6, 3.2]} />
        <meshStandardMaterial color="#1e1f22" roughness={0.95} />
      </mesh>

      {/* Ceiling (y = 3.2) */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 3.2, 0]}>
        <planeGeometry args={[8, 6]} />
        <meshStandardMaterial color="#141518" roughness={0.96} />
      </mesh>
    </group>
  );
}
