export type TrafficKind =
  | "sedan"
  | "coupe"
  | "hatch"
  | "wagon"
  | "suv"
  | "pickup"
  | "van"
  | "boxtruck"
  | "bus"
  | "sports"
  | "muscle"
  | "taxi";

export interface TrafficSpec {
  readonly kind: TrafficKind;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly mass: number;
  readonly maxSpeed: number;
  readonly accel: number;
  readonly decel: number;
  readonly color: number;
  readonly accent: number;
}

export interface TrafficVehicle {
  id: number;
  spec: TrafficSpec;
  /** Arc-length position along highway centerline (world/path space, not shifted). */
  s: number;
  /** Lateral offset from centerline in path-left convention (+left, -right). */
  laneOffset: number;
  targetLaneOffset: number;
  laneIndex: number; // 0 = inner forward lane
  speed: number;
  desiredSpeed: number;
  accel: number;
  heading: number;
  /** World position (shifted/render space) cached for rendering/collision. */
  x: number;
  z: number;
  y: number;
  /** Previous world position for swept collision. */
  prevX: number;
  prevZ: number;
  /** 0..1 lane change progress; 0 when not changing. */
  laneChangeT: number;
  laneChangeDir: -1 | 0 | 1;
  laneChangeCooldown: number;
  laneChangeFromOffset: number;
  // Behavior flags
  erratic: boolean;
  indicator: -1 | 0 | 1;
  brakeLight: number; // 0..1
  hornReaction: number; // seconds remaining
  // Visual variation
  seed: number;
  paintJitter: number;
  dirt: number;
  // collision
  radius: number;
  alive: boolean;
}

export interface TrafficObstacle {
  s: number;
  laneOffset: number;
  speed: number;
  radius: number;
  length: number;
}
