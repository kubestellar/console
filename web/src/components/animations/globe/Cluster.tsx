import { useRef, useState, useMemo, useEffect } from "react"
import { useFrame } from "@react-three/fiber"
import { Sphere } from "@react-three/drei/core/shapes.js"
import { Line } from "@react-three/drei/core/Line.js"
import { Text } from "@react-three/drei/core/Text.js"
import { Billboard } from "@react-three/drei/core/Billboard.js"
import { Group, Vector3 } from "three"

// KubeStellar theme colors (three.js requires raw color strings, not CSS vars)
// ai-quality-ignore: palette mirrors globe/colors.ts for the three.js scene graph
const COLORS = {
  primary: "#1a90ff", // ai-quality-ignore
  secondary: "#6236FF", // ai-quality-ignore
  highlight: "#00C2FF", // ai-quality-ignore
  success: "#00E396", // ai-quality-ignore
  background: "#0a0f1c", // ai-quality-ignore
}

const NODE_TEXT_COLOR = "#c8d6e5" // ai-quality-ignore: three.js needs raw color strings
const NODE_ACTIVATION_INTERVAL_MS = 3000

// Cluster visualization with dynamic elements
interface ClusterProps {
  position?: [number, number, number]
  name: string
  nodeCount: number
  radius: number
  color: string
  description?: string
}

const Cluster = ({
  position = [0, 0, 0],
  name,
  nodeCount,
  radius,
  color,
  description,
}: ClusterProps) => {
  const clusterRef = useRef<Group>(null)
  const [activeNodes, setActiveNodes] = useState<number[]>([])
  const [hovered, setHovered] = useState(false)

  // Generate nodes
  const nodes = useMemo(() => {
    return Array.from({ length: nodeCount }, (_, i) => {
      const phi = Math.acos(-1 + (2 * i) / nodeCount)
      const theta = Math.sqrt(nodeCount * Math.PI) * phi

      return [
        radius * Math.cos(theta) * Math.sin(phi),
        radius * Math.sin(theta) * Math.sin(phi),
        radius * Math.cos(phi),
      ] as [number, number, number]
    })
  }, [nodeCount, radius])

  // Randomly activate nodes
  useEffect(() => {
    const interval = setInterval(() => {
      const randomNodes = Array.from(
        { length: Math.floor(nodeCount / 3) },
        () => Math.floor(Math.random() * nodeCount)
      )
      setActiveNodes(randomNodes)
    }, NODE_ACTIVATION_INTERVAL_MS)

    return () => clearInterval(interval)
  }, [nodeCount])

  // Animate cluster
  useFrame(state => {
    if (clusterRef.current) {
      clusterRef.current.rotation.y = state.clock.getElapsedTime() * 0.1
      clusterRef.current.rotation.x =
        Math.sin(state.clock.getElapsedTime() * 0.2) * 0.05

      // Scale effect on hover
      const targetScale = hovered ? 1.05 : 1
      clusterRef.current.scale.lerp(
        new Vector3(targetScale, targetScale, targetScale),
        0.1
      )
    }
  })

  return (
    <group
      position={position}
      onPointerOver={() => setHovered(true)}
      onPointerOut={() => setHovered(false)}
    >
      {/* Cluster boundary — subtler wireframe with soft glow on hover */}
      <Sphere args={[radius * 1.2, 32, 32]}>
        <meshPhongMaterial
          color={color}
          transparent
          opacity={hovered ? 0.2 : 0.1}
          wireframe
          emissive={color}
          emissiveIntensity={hovered ? 0.25 : 0.08}
        />
      </Sphere>

      {/* Outer glow shell (visible on hover) */}
      {hovered && (
        <Sphere args={[radius * 1.35, 24, 24]}>
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.06}
            depthWrite={false}
          />
        </Sphere>
      )}

      {/* Cluster name */}
      <Billboard position={[0, radius * 1.5, 0]}>
        <Text
          fontSize={0.16}
          color={color}
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.012}
          outlineColor={COLORS.background}
        >
          {name}
        </Text>

        {/* Description (only shown when hovered) */}
        {description && hovered && (
          <Text
            position={[0, 0.22, 0]}
            fontSize={0.09}
            color={NODE_TEXT_COLOR}
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.005}
            outlineColor={COLORS.background}
            maxWidth={2.2}
            textAlign="center"
          >
            {description}
          </Text>
        )}
      </Billboard>

      {/* Nodes — varied sizes for visual interest */}
      <group ref={clusterRef}>
        {nodes.map((nodePos, idx) => {
          const isActive = activeNodes.includes(idx)
          const nodeSize = 0.06 + (idx % 3) * 0.02
          return (
            <group key={idx}>
              <Sphere position={nodePos} args={[nodeSize, 16, 16]}>
                <meshPhongMaterial
                  color={isActive ? COLORS.success : color}
                  emissive={isActive ? color : color}
                  emissiveIntensity={isActive ? 0.6 : 0.1}
                />
              </Sphere>

              {/* Connect to some other nodes — thinner lines */}
              {idx % 2 === 0 &&
                nodes
                  .slice(idx + 1)
                  .filter((_, i) => i % 3 === 0)
                  .map((target, targetIdx) => (
                    <Line
                      key={targetIdx}
                      points={[nodePos, target]}
                      color={color}
                      lineWidth={0.6}
                      transparent
                      opacity={0.2}
                    />
                  ))}
            </group>
          )
        })}
      </group>
    </group>
  )
}

export default Cluster
