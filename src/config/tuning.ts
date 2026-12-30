/**
 * MIDNIGHT VECTOR — master tuning file.
 *
 * Every gameplay, vehicle-dynamics, camera, world, traffic, scoring, audio and
 * rendering tuning value lives here. Per-car hardware data (mass, torque curve,
 * gear ratios, dimensions) lives in public/assets/cars.json.
 */
export const TUNING = {
  simulation: {
    physicsHz: 240,
    maxFrameDt: 0.1,
    maxStepsPerFrame: 24,
    maxSubstepsCollision: 6,
  },

  physics: {
    gravity: 9.81,
    airDensity: 1.225,
    rollingResistance: 0.013,
    dryGripScale: 1.0,
    wetGripScale: 0.72,
    minNormalLoad: 18,
    maxSteerVisualDeg: 35,
    bodyDragLateralShare: 0.65,
  },

  tire: {
    // Normalised simplified Pacejka magic formula.
    pacejkaB: 9.0,
    pacejkaC: 1.45,
    pacejkaE: 0.55,
    // Slip smoothing floors keep the model well conditioned at low speed.
    slipRatioSpeedFloor: 1.8,
    slipAngleSpeedFloor: 0.9,
    maxSlipRatio: 6.0,
    tanAlphaClamp: 4.0,
    loadSensitivity: 0.085,
    loadSensitivityMinFactor: 0.68,
    loadSensitivityMaxFactor: 1.22,
    lowSpeedLinearisation: 0.35,
  },

  chassis: {
    bumpStopTravel: 0.085,
    bumpStopRate: 3_200_000,
    bumpStopDamping: 9_000,
    droopStopTravel: 0.075,
    droopStopRate: 2_200_000,
    droopStopDamping: 7_000,
    maxPitchRad: 0.11,
    maxRollRad: 0.14,
    minHeave: -0.09,
    maxHeave: 0.11,
    restLoadTransferScale: 1.0,
    suspensionHeightMomentShare: 1.0,
  },

  drivetrain: {
    clutchStiffness: 12,
    clutchEngageRate: 20.0,
    clutchReleaseRate: 17.0,
    clutchMinEngagement: 0.0,
    shiftTime: 0.16,
    reverseHoldTime: 0.9,
    reverseExitHoldTime: 0.16,
    reverseMaxSpeed: 0.65,
    driveEngageMaxSpeed: 1.2,
    shiftCooldown: 0.12,
    autoUpshiftRpmSpan: 1700,
    autoDownshiftRpmSpan: 1100,
    autoSportUpshiftBias: 120,
    autoCreepSpeed: 0.8,
    reverseEngageMaxSpeed: 0.15,
    manualLaunchRpm: 1250,
    manualClutchReleaseSlipRpm: 450,
    manualClutchReleaseSpeed: 2.4,
    limiterExitMarginRad: 25,
    idleGovernorGain: 1.5,
    engineMinOmegaFactor: 0.55,
    engineMaxOverRevRad: 180,
    lsdEngageSpeed: 1.2,
    centerLsdEngage: 1.0,
    brakeTorqueSlewRate: 14000,
    gearDisplayNeutral: 0,
  },

  steering: {
    lowMaxAngleDeg: 34,
    lowSpeedLimit: 6.0,
    // Forza Horizon-style speed sensitivity: grip driving asks for ~1.4 g at the
    // front axle instead of stopping at 1 g, so the car turns in eagerly at
    // street speeds and settles into mild, readable understeer at the limit.
    maxLateralAccel: 13.5,
    highSpeedRef: 84,
    reachTimeLow: 0.28,
    reachTimeHigh: 0.21,
    returnRateMultiplier: 1.7,
    // Keyboard steering is speed-sensitive: full lock takes ~0.1 s at walking
    // pace but ~0.25 s at highway speed, so taps make small corrections at
    // 150+ km/h. Releasing keys (and flicking to opposite lock) stays quick,
    // and inside a drift the keys respond almost immediately.
    keyboardRampRate: 10.0,
    keyboardRampRateHigh: 4.0,
    keyboardReturnRate: 10.0,
    keyboardDriftRampRate: 12.0,
    gamepadDeadzone: 0.09,
    gamepadExponent: 1.55,
    ackermannShare: 0.85,
  },

  // Handbrake drifting. Pulling the handbrake locks the rear wheels, opens the
  // clutch (so the engine free-revs instead of bogging), and enters "drift
  // mode": the steering lock opens up to full countersteer/turn-in angle and
  // ESC + TC stand down so they do not cancel the slide. Drift mode holds
  // while the handbrake is down, while the car keeps sliding, and briefly after.
  drift: {
    handbrakeThreshold: 0.05,
    steeringLockDeg: 32,
    // Drift lock stays speed-sensitive: lockOffset + atan(wheelbase * accel / v^2),
    // capped at steeringLockDeg. About 21 degrees at 90 km/h, 16 at 120 km/h,
    // full lock below ~60 km/h. Enough to flick, hold and catch a slide without
    // turning full lock at speed into an instant spin the other way.
    steeringLockOffsetDeg: 8,
    steeringLockAccel: 55,
    steeringEngageTime: 0.06,
    steeringReleaseTime: 0.3,
    steeringHoldTime: 0.55,
    steeringReachTime: 0.19,
    slideOnDeg: 5,
    slideFullDeg: 16,
    slideKeepDeg: 8,
    // Forza-style steering assist: while the car is sliding, the front wheels
    // are biased toward the direction of travel (self-aligning countersteer).
    // With no steering input the car straightens itself out of a slide; steering
    // into the slide adds angle, countersteering subtracts it.
    countersteerAssist: 1.0,
    assistHoldTime: 0.35,
    tcReleaseRate: 9.0,
    escReleaseRate: 60000,
  },

  assists: {
    tc: {
      slipThreshold: 0.14,
      lateralSlipThreshold: 0.24,
      cutGain: 2.6,
      cutRampUp: 22.0,
      cutReleaseRate: 4.5,
      maxCut: 0.82,
      minSpeed: 1.0,
    },
    abs: {
      // Peak longitudinal grip sits around 0.35-0.4 slip; regulate near it
      // rather than on the low-slip linear part of the Pacejka curve.
      targetSlip: -0.28,
      lockReleaseGain: 3.2,
      lockApplyGain: 1.0,
      releaseRate: 18.0,
      applyRate: 8.0,
      minGain: 0.18,
      minSpeed: 1.6,
    },
    esc: {
      yawDeadzone: 0.035,
      yawErrorGain: 2600,
      maxBrakeTorque: 5200,
      desiredYawGripFactor: 0.9,
      maxDesiredYawSpeed: 0.6,
      understeerBias: 1.0,
      oversteerBias: 1.15,
      throttleCut: 0.32,
      minSpeed: 7.5,
      brakeRampRate: 20000,
      throttleCutRamp: 4.0,
      throttleCutGain: 2.0,
    },
  },

  collision: {
    restitution: 0.16,
    friction: 0.28,
    skin: 0.004,
    circleCount: 3,
  },

  camera: {
    chaseDistance: 6.2,
    chaseHeight: 2.25,
    chaseLateralShift: 0.0,
    lookAhead: 4.3,
    lookHeight: 0.92,
    baseFov: 58,
    maxFov: 78,
    fovSpeedStart: 18,
    fovSpeedEnd: 84,
    positionSmoothing: 5.2,
    lookSmoothing: 8.0,
    rollFactor: 0.12,
    // Drift view: the chase camera swings part-way toward the direction of travel
    // while the car is sliding, so a drift reads as the car rotating in frame
    // rather than the whole world spinning around a camera locked to the body.
    driftFollow: 0.55,
    driftFollowMaxDeg: 32,
    driftFollowSmoothing: 5.5,
    shakeSpeedStart: 30,
    shakeSpeedEnd: 90,
    shakeMax: 0.02,
    near: 0.08,
    far: 3600,
  },

  world: {
    roadHalfWidth: 9.6,
    laneWidth: 3.6,
    laneCenters: [-5.4, -1.8, 1.8, 5.4],
    lineEdgeOffset: 7.2,
    barrierOffset: 10.35,
    visualRailOffset: 10.55,
    railHeight: 0.82,
    roadTileLength: 14,
    roadStep: 4,
    gravelWidth: 2.5,
    testLoop: {
      straightHalfLength: 650,
      turnRadius: 900,
      startOffset: 1.8,
      startS: 28,
      gantryS: 72,
      lightSpacing: 64,
      groundRadius: 3400,
    },
    highway: {
      seed: 1337,
      // Cross section: 4 x 3.6 m lanes each way, median, shoulders, barriers.
      laneWidth: 3.6,
      lanesPerDirection: 4,
      medianHalfWidth: 1.6,
      shoulderWidth: 2.4,
      barrierInset: 0.35,
      // Generated path.
      sampleStep: 6,
      segmentLength: 220,
      // Heading is a sum of seeded waves; curvature stays gentle for 300 km/h.
      curvatureWaveA: 0.00055,
      curvatureWaveB: 0.00035,
      curvatureWaveC: 0.00018,
      wavelengthA: 900,
      wavelengthB: 520,
      wavelengthC: 260,
      maxCurvature: 0.00075,
      // Chunk streaming.
      chunkLength: 120,
      activeChunksBehind: 2,
      activeChunksAhead: 7,
      colliderStep: 8,
      // Scenery / props.
      lightSpacing: 72,
      gantrySpacing: 900,
      overpassSpacing: 1800,
      tunnelSpacing: 3600,
      tunnelLength: 180,
      // Floating origin.
      floatingOriginStep: 500,
      // Start pose.
      startS: 120,
      startLane: 1, // 0 = inner-most forward lane (next to median)
    },
  },

  traffic: {
    enabled: true,
    maxVehicles: 28,
    spawnAheadMin: 90,
    spawnAheadMax: 520,
    spawnBehind: 140,
    despawnBehind: 220,
    despawnAhead: 700,
    minSpawnGap: 28,
    // IDM (Intelligent Driver Model) defaults.
    idm: {
      desiredTimeHeadway: 1.35,
      minGap: 2.2,
      maxAccel: 1.8,
      comfortableDecel: 2.8,
      delta: 4,
      // Extra braking authority for emergencies (still realistic).
      maxDecel: 7.5,
    },
    // MOBIL lane-change.
    mobil: {
      politeness: 0.15,
      advantageThreshold: 0.22,
      minGap: 2.8,
      safeBraking: 4.5,
      cooldown: 2.8,
      laneChangeDuration: 2.2,
    },
    // Lane speed bias (inner lanes faster). m/s offsets added to base desired speed.
    laneSpeedBias: [6, 2, -2, -6],
    // Base desired speed range by vehicle class (m/s).
    speedMin: 18,
    speedMax: 36,
    erraticChance: 0.18,
    erraticSpeedVariance: 0.18,
    // Reaction to player/horn.
    hornReactDistance: 55,
    hornBrakeBias: -2.5,
    hornLaneBias: 0.15,
    // Visual/collision sizing.
    collisionRadiusScale: 0.48,
    playerCollisionRadius: 1.15,
    // Spawn weights must sum roughly; normalised at runtime.
  },

  render: {
    exposure: 1.02,
    maxPixelRatio: 1.75,
    shadowMapSize: 2048,
    shadowRange: 34,
    fogColor: 0x4a3d58,
    fogDensity: 0.00085,
    environmentIntensity: 0.9,
    sun: {
      color: 0xffb27a,
      intensity: 2.05,
      azimuthDeg: -38,
      elevationDeg: 14,
      offset: 70,
    },
    hemisphere: {
      skyColor: 0x8da4e8,
      groundColor: 0x3a2c2c,
      intensity: 0.62,
    },
    ambient: {
      color: 0x4d4a73,
      intensity: 0.24,
    },
    headlights: {
      color: 0xfff0d2,
      intensity: 780,
      distance: 85,
      angle: 0.46,
      penumbra: 0.72,
      decay: 1.55,
      targetZ: 17,
      targetY: 0.05,
    },
    taillights: {
      emissiveIntensity: 3.4,
      glowSize: 0.42,
      headlightGlowSize: 0.62,
    },
    bloom: {
      enabled: false,
      strength: 0.22,
      radius: 0.5,
      threshold: 0.86,
    },
    anisotropy: 8,
    carShadows: true,
  },

  scoring: {
    minSpeedKmh: 80,
    basePointsPerMeter: 0.55,
    speedScale: 0.018,
    comboDecayPerSecond: 1.0,
    comboDecayBelowFloor: 2.0,
    comboFloorKmh: 70,
    nearMissGap: 1.2,
    nearMissMinClosingSpeed: 8.5,
    nearMissBase: 120,
    nearMissTightGap: 0.75,
    nearMissTightBonus: 80,
    splitWindowSeconds: 0.85,
    splitBonus: 220,
    oncomingBonus: 140,
    maxMultiplier: 10,
    multiplierPerNearMiss: 0.35,
    lightContactMultiplierFactor: 0.5,
    hardCrashNormalImpulse: 4.5,
    maxCrashes: 3,
    comboMaxTime: 4,
  },

  debug: {
    telemetryHz: 12,
    fpsWindowSeconds: 1.0,
    showTelemetryOnStart: true,
  },
} as const;

export type Tuning = typeof TUNING;
