import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import gsap from "gsap";

export interface CaseRoadStop {
  id: string;
  x: number;
  side: "above" | "below";
  isDimmed: boolean;
  isSelected: boolean;
}

interface CaseRoadSceneProps {
  stops: CaseRoadStop[];
  roadLength: number;
  targetStopId: string | null;
  cameraX: number;
  zoom: number;
  arrivedVersion: number;
  onCarArrive: (stopId: string) => void;
  onCarDepart: () => void;
}

const ROAD_WIDTH = 4.65;
const STOP_LANE_Z = 0.0;

function PoliceCar({
  stops,
  targetStopId,
  onCarArrive,
  onCarDepart,
}: {
  stops: CaseRoadStop[];
  targetStopId: string | null;
  onCarArrive: (stopId: string) => void;
  onCarDepart: () => void;
}) {
  const carRef = useRef<THREE.Group>(null);
  const wheelRefs = useRef<Array<THREE.Mesh | null>>([]);
  const redBarRef = useRef<THREE.Mesh>(null);
  const blueBarRef = useRef<THREE.Mesh>(null);
  const redMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const blueMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const carStateRef = useRef({
    x: stops[0]?.x ?? 0,
    facing: 1,
    moving: false,
    flashing: false,
    flashUntil: 0,
    activeStopId: stops[0]?.id ?? null,
    lastX: stops[0]?.x ?? 0,
  });

  // Snap initial car position cleanly when stops first appear
  useEffect(() => {
    const car = carRef.current;
    if (!car || stops.length === 0) return;
    if (!carStateRef.current.activeStopId || !stops.some((s) => s.id === carStateRef.current.activeStopId)) {
      carStateRef.current.x = stops[0].x;
      carStateRef.current.lastX = stops[0].x;
      carStateRef.current.activeStopId = stops[0].id;
      car.position.x = stops[0].x;
      onCarArrive(stops[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stops.length]);

  // Smooth GSAP retargeting with zero queued trips or jumps
  useEffect(() => {
    if (!targetStopId) return;
    const stop = stops.find((s) => s.id === targetStopId);
    if (!stop) return;

    const st = carStateRef.current;
    const dx = stop.x - st.x;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    gsap.killTweensOf(st, "x");

    if (Math.abs(dx) < 0.05) {
      st.activeStopId = stop.id;
      st.moving = false;
      st.flashing = true;
      st.flashUntil = performance.now() + 2600;
      onCarArrive(stop.id);
      return;
    }

    st.facing = dx >= 0 ? 1 : -1;
    st.moving = true;
    st.flashing = true;
    onCarDepart();

    const duration = reducedMotion
      ? 0.05
      : Math.max(0.45, Math.min(2.1, Math.abs(dx) * 0.24));

    gsap.to(st, {
      x: stop.x,
      duration,
      ease: "power2.inOut",
      onComplete: () => {
        st.moving = false;
        st.activeStopId = stop.id;
        st.flashing = true;
        st.flashUntil = performance.now() + 2800;
        onCarArrive(stop.id);
      },
    });
  }, [targetStopId, stops, onCarArrive, onCarDepart]);

  useFrame((state, delta) => {
    const car = carRef.current;
    if (!car) return;
    const st = carStateRef.current;

    car.position.x = st.x;
    car.position.z = STOP_LANE_Z + (st.facing >= 0 ? 0.92 : -0.92);

    const targetRotY = st.facing >= 0 ? 0 : Math.PI;
    car.rotation.y += (targetRotY - car.rotation.y) * Math.min(1, delta * 12);

    // Rotate wheels proportional to travel distance
    const moved = st.x - st.lastX;
    st.lastX = st.x;
    const wheelDelta = (moved * st.facing) / 0.16;
    for (const w of wheelRefs.current) {
      if (w) w.rotation.z -= wheelDelta;
    }

    // Flash red/blue light bar while moving or just arrived
    const now = performance.now();
    const isFlashActive = st.moving || (st.flashing && now < st.flashUntil);
    const t = state.clock.elapsedTime;
    const pulseRed = isFlashActive ? (Math.sin(t * 16) > 0 ? 2.6 : 0.2) : 0.45;
    const pulseBlue = isFlashActive ? (Math.sin(t * 16) <= 0 ? 2.6 : 0.2) : 0.45;

    if (redMatRef.current) redMatRef.current.emissiveIntensity = pulseRed;
    if (blueMatRef.current) blueMatRef.current.emissiveIntensity = pulseBlue;
  });

  return (
    <group ref={carRef} position={[stops[0]?.x ?? 0, 0.14, 0.92]} scale={1.85}>
      {/* Main lower chassis (dark navy/charcoal patrol body) */}
      <mesh position={[0, 0.2, 0]} castShadow>
        <boxGeometry args={[1.18, 0.24, 0.56]} />
        <meshStandardMaterial color="#182722" roughness={0.35} metalness={0.55} />
      </mesh>
      {/* Brass side stripe */}
      <mesh position={[0, 0.2, 0.285]}>
        <boxGeometry args={[1.08, 0.045, 0.01]} />
        <meshStandardMaterial color="#c5a059" roughness={0.3} metalness={0.75} />
      </mesh>
      <mesh position={[0, 0.2, -0.285]}>
        <boxGeometry args={[1.08, 0.045, 0.01]} />
        <meshStandardMaterial color="#c5a059" roughness={0.3} metalness={0.75} />
      </mesh>
      {/* Cabin */}
      <mesh position={[-0.08, 0.41, 0]} castShadow>
        <boxGeometry args={[0.64, 0.22, 0.48]} />
        <meshStandardMaterial color="#e6ebe8" roughness={0.32} metalness={0.2} />
      </mesh>
      {/* Tinted Windshield */}
      <mesh position={[0.25, 0.4, 0]} rotation={[0, 0, -0.22]}>
        <boxGeometry args={[0.04, 0.19, 0.44]} />
        <meshStandardMaterial color="#0f172a" roughness={0.15} metalness={0.85} />
      </mesh>
      {/* Light bar base */}
      <mesh position={[-0.08, 0.55, 0]}>
        <boxGeometry args={[0.14, 0.05, 0.34]} />
        <meshStandardMaterial color="#1f2937" roughness={0.5} />
      </mesh>
      {/* Red light bar */}
      <mesh ref={redBarRef} position={[-0.08, 0.56, 0.09]}>
        <boxGeometry args={[0.1, 0.06, 0.13]} />
        <meshStandardMaterial
          ref={redMatRef}
          color="#ef4444"
          emissive="#ef4444"
          emissiveIntensity={0.6}
        />
      </mesh>
      {/* Blue light bar */}
      <mesh ref={blueBarRef} position={[-0.08, 0.56, -0.09]}>
        <boxGeometry args={[0.1, 0.06, 0.13]} />
        <meshStandardMaterial
          ref={blueMatRef}
          color="#3b82f6"
          emissive="#3b82f6"
          emissiveIntensity={0.6}
        />
      </mesh>
      {/* Headlights */}
      <mesh position={[0.59, 0.2, 0.18]}>
        <boxGeometry args={[0.03, 0.06, 0.09]} />
        <meshStandardMaterial color="#fef3c7" emissive="#fde68a" emissiveIntensity={1.6} />
      </mesh>
      <mesh position={[0.59, 0.2, -0.18]}>
        <boxGeometry args={[0.03, 0.06, 0.09]} />
        <meshStandardMaterial color="#fef3c7" emissive="#fde68a" emissiveIntensity={1.6} />
      </mesh>
      {/* 4 Rotating Wheels */}
      {[
        [-0.36, 0.12, 0.29],
        [0.36, 0.12, 0.29],
        [-0.36, 0.12, -0.29],
        [0.36, 0.12, -0.29],
      ].map(([wx, wy, wz], idx) => (
        <mesh
          key={idx}
          ref={(el) => {
            wheelRefs.current[idx] = el;
          }}
          position={[wx, wy, wz]}
          rotation={[Math.PI / 2, 0, 0]}
        >
          <cylinderGeometry args={[0.13, 0.13, 0.09, 14]} />
          <meshStandardMaterial color="#0b0f0d" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function RoadCameraRig({
  cameraX,
  zoom,
}: {
  cameraX: number;
  zoom: number;
}) {
  const { camera } = useThree();

  useFrame((_, delta) => {
    const t = Math.min(1, delta * 7.5);
    const targetX = cameraX;
    camera.position.x += (targetX - camera.position.x) * t;
    camera.lookAt(camera.position.x, 0, 0);
    if (camera instanceof THREE.OrthographicCamera) {
      const targetZoom = 46 * zoom;
      if (Math.abs(camera.zoom - targetZoom) > 0.05) {
        camera.zoom += (targetZoom - camera.zoom) * t;
        camera.updateProjectionMatrix();
      }
    }
  });

  return null;
}

export function CaseRoadScene({
  stops,
  roadLength,
  targetStopId,
  cameraX,
  zoom,
  onCarArrive,
  onCarDepart,
}: CaseRoadSceneProps) {
  const halfRoad = roadLength / 2;
  const visibleWindow = 22 / Math.max(0.45, zoom);

  const visibleLamps = useMemo(() => {
    const spacing = 5.4;
    const count = Math.ceil(roadLength / spacing);
    const out: Array<{ x: number; side: number; key: string }> = [];
    for (let i = 0; i <= count; i++) {
      const x = -halfRoad + i * spacing;
      if (Math.abs(x - cameraX) > visibleWindow + 6) continue;
      out.push({ x, side: i % 2 === 0 ? -1 : 1, key: `lamp-${i}` });
    }
    return out;
  }, [roadLength, halfRoad, cameraX, visibleWindow]);

  const dashes = useMemo(() => {
    const out: number[] = [];
    for (let x = -halfRoad + 0.8; x < halfRoad - 0.8; x += 1.4) {
      if (Math.abs(x - cameraX) > visibleWindow + 4) continue;
      out.push(x);
    }
    return out;
  }, [halfRoad, cameraX, visibleWindow]);

  return (
    <Canvas
      orthographic
      camera={{
        position: [cameraX, 8.8, 12.2],
        zoom: 46 * zoom,
        near: 0.1,
        far: 120,
      }}
      dpr={[1, 1.5]}
      style={{ width: "100%", height: "100%" }}
    >
      <color attach="background" args={["#132620"]} />
      <ambientLight intensity={0.72} color="#dce5e1" />
      <directionalLight position={[8, 16, 10]} intensity={1.05} color="#fff2d6" />

      <RoadCameraRig cameraX={cameraX} zoom={zoom} />

      {/* Ground matte forest-green plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
        <planeGeometry args={[roadLength + 60, 48]} />
        <meshStandardMaterial color="#132620" roughness={0.96} />
      </mesh>

      {/* Road asphalt surface */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[roadLength + 12, ROAD_WIDTH]} />
        <meshStandardMaterial color="#1b2b25" roughness={0.9} />
      </mesh>

      {/* Brass Kerbs (top & bottom edges) */}
      <mesh position={[0, 0.04, -(ROAD_WIDTH / 2 + 0.09)]}>
        <boxGeometry args={[roadLength + 12, 0.08, 0.18]} />
        <meshStandardMaterial color="#3c5249" roughness={0.7} />
      </mesh>
      <mesh position={[0, 0.04, ROAD_WIDTH / 2 + 0.09]}>
        <boxGeometry args={[roadLength + 12, 0.08, 0.18]} />
        <meshStandardMaterial color="#3c5249" roughness={0.7} />
      </mesh>

      {/* Subtle brass lane markings (cull off-screen) */}
      {dashes.map((dx, i) => (
        <mesh key={i} rotation={[-Math.PI / 2, 0, 0]} position={[dx, 0.015, 0]}>
          <planeGeometry args={[0.72, 0.09]} />
          <meshBasicMaterial color="#c5a059" transparent opacity={0.78} />
        </mesh>
      ))}

      {/* Street lamps (culled to visible window for 60fps at 50+ cases) */}
      {visibleLamps.map((lamp) => {
        const z = lamp.side * (ROAD_WIDTH / 2 + 0.55);
        return (
          <group key={lamp.key} position={[lamp.x, 0, z]}>
            <mesh position={[0, 0.9, 0]}>
              <cylinderGeometry args={[0.04, 0.055, 1.8, 8]} />
              <meshStandardMaterial color="#2a3d36" roughness={0.5} metalness={0.7} />
            </mesh>
            <mesh position={[0, 1.82, -lamp.side * 0.25]}>
              <sphereGeometry args={[0.1, 10, 10]} />
              <meshStandardMaterial
                color="#fef3c7"
                emissive="#c5a059"
                emissiveIntensity={1.25}
              />
            </mesh>
          </group>
        );
      })}

      {/* Stop pads along the road */}
      {stops.map((stop) => {
        if (Math.abs(stop.x - cameraX) > visibleWindow + 4) return null;
        return (
          <group key={stop.id} position={[stop.x, 0.02, 0]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.26, 0.36, 24]} />
              <meshBasicMaterial
                color={stop.isSelected ? "#e6c980" : stop.isDimmed ? "#3c5249" : "#c5a059"}
                transparent
                opacity={stop.isDimmed ? 0.3 : 0.9}
              />
            </mesh>
          </group>
        );
      })}

      {/* Patrol Police Car */}
      {stops.length > 0 && (
        <PoliceCar
          stops={stops}
          targetStopId={targetStopId}
          onCarArrive={onCarArrive}
          onCarDepart={onCarDepart}
        />
      )}
    </Canvas>
  );
}
