import {
  BATTERY_AMMO_DRAIN,
  BATTERY_HIT_RADIUS,
  CITY_WIDTH,
  ENEMY_IMPACT_RADIUS,
  EXPLOSION_GROW_RATE,
  EXPLOSION_INITIAL_RADIUS,
  EXPLOSION_SHRINK_RATE,
  MISSILE_BATTERY_WIDTH,
  MISSILE_DESTROY_POINTS,
  PLAYER_EXPLOSION_RADIUS,
  PLAYER_MISSILE_SPEED,
  TRAIL_MAX_LENGTH,
  type City,
  type EnemyMissile,
  type Explosion,
  type MissileBattery,
  type PlayerMissile,
} from './MissileCommand.constants'

export interface MissileCommandTickState {
  cities: City[]
  batteries: MissileBattery[]
  enemyMissiles: EnemyMissile[]
  playerMissiles: PlayerMissile[]
  explosions: Explosion[]
}

export interface MissileCommandTickResult {
  playerMissiles: PlayerMissile[]
  explosions: Explosion[]
  enemyMissiles: EnemyMissile[]
  cities: City[]
  batteries: MissileBattery[]
  scoreDelta: number
  hasGroundImpact: boolean
}

export function stepMissileCommandTick(
  state: MissileCommandTickState,
  nextId: () => number,
): MissileCommandTickResult {
  // ── Step 1: Advance player missiles; collect new explosions from arrivals ──
  const newExplosionsFromMissiles: Explosion[] = []
  const updatedPlayerMissiles = state.playerMissiles
    .map(m => {
      const dx = m.targetX - m.x
      const dy = m.targetY - m.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist < PLAYER_MISSILE_SPEED) {
        newExplosionsFromMissiles.push({
          id: nextId(),
          x: m.targetX,
          y: m.targetY,
          radius: EXPLOSION_INITIAL_RADIUS,
          maxRadius: PLAYER_EXPLOSION_RADIUS,
          growing: true,
        })
        return null
      }
      return {
        ...m,
        x: m.x + (dx / dist) * PLAYER_MISSILE_SPEED,
        y: m.y + (dy / dist) * PLAYER_MISSILE_SPEED,
      }
    })
    .filter(Boolean) as PlayerMissile[]

  // ── Step 2: Advance existing explosions + append newly created ones ──
  const updatedExplosions: Explosion[] = [
    ...state.explosions
      .map(ex => {
        if (ex.growing) {
          const newR = ex.radius + EXPLOSION_GROW_RATE
          if (newR >= ex.maxRadius) return { ...ex, radius: ex.maxRadius, growing: false }
          return { ...ex, radius: newR }
        }
        const newR = ex.radius - EXPLOSION_SHRINK_RATE
        if (newR <= 0) return null
        return { ...ex, radius: newR }
      })
      .filter(Boolean) as Explosion[],
    ...newExplosionsFromMissiles,
  ]

  // ── Step 3: Move enemy missiles; check explosion collisions and ground impact
  //    in a single pass so newly-created explosions can intercept this tick ──
  let scoreDelta = 0
  const groundImpactMissiles: EnemyMissile[] = []

  const updatedEnemyMissiles = state.enemyMissiles
    .map(m => {
      const dx = m.targetX - m.x
      const dy = m.targetY - m.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist < m.speed + 1) {
        groundImpactMissiles.push(m)
        return null
      }
      const nx = m.x + (dx / dist) * m.speed
      const ny = m.y + (dy / dist) * m.speed
      const newTrail = [...m.trail, { x: m.x, y: m.y }].slice(-TRAIL_MAX_LENGTH)
      for (const ex of updatedExplosions) {
        const exDx = nx - ex.x
        const exDy = ny - ex.y
        if (Math.sqrt(exDx * exDx + exDy * exDy) < ex.radius) {
          scoreDelta += MISSILE_DESTROY_POINTS
          return null
        }
      }
      return { ...m, x: nx, y: ny, trail: newTrail }
    })
    .filter(Boolean) as EnemyMissile[]

  // ── Step 4: Apply ground-impact side effects to cities and batteries ──
  let updatedCities = state.cities
  let updatedBatteries = state.batteries

  for (const m of groundImpactMissiles) {
    updatedExplosions.push({
      id: nextId(),
      x: m.targetX,
      y: m.targetY,
      radius: EXPLOSION_INITIAL_RADIUS,
      maxRadius: ENEMY_IMPACT_RADIUS,
      growing: true,
    })
    updatedCities = updatedCities.map(c => {
      if (!c.alive) return c
      if (Math.abs(c.x - m.targetX) < CITY_WIDTH) return { ...c, alive: false }
      return c
    })
    updatedBatteries = updatedBatteries.map(b => {
      const bDx = b.x + MISSILE_BATTERY_WIDTH / 2 - m.targetX
      if (Math.abs(bDx) < MISSILE_BATTERY_WIDTH + BATTERY_HIT_RADIUS && b.ammo > 0) {
        return { ...b, ammo: Math.max(0, b.ammo - BATTERY_AMMO_DRAIN) }
      }
      return b
    })
  }

  return {
    playerMissiles: updatedPlayerMissiles,
    explosions: updatedExplosions,
    enemyMissiles: updatedEnemyMissiles,
    cities: updatedCities,
    batteries: updatedBatteries,
    scoreDelta,
    hasGroundImpact: groundImpactMissiles.length > 0,
  }
}
