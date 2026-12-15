import { useMemo } from "react"
import { CanvasTexture, SRGBColorSpace } from "three"

/**
 * Canvas-texture sprite label (the lightweight replacement for drei's
 * troika-backed <Text>): the globe's labels render the same strings with a
 * 2-D canvas drawn into a THREE.Sprite, which ships zero extra vendor code,
 * while @react-three/drei/core/Text.js pulls troika-three-text,
 * troika-three-utils, troika-worker-utils, webgl-sdf-generator and bidi-js
 * (~200KB) into the lazy globe chunk (issue #25883: the chunk reads 1.1M).
 *
 * Props mirror the subset of drei's <Text> API the globe's call sites use:
 * fontSize and position map directly; outlineWidth draws a second stroke
 * pass under the fill (the outline the login globe uses for contrast
 * against the starfield); maxWidth wraps the description label.
 */
interface SpriteLabelProps {
  children: string
  fontSize?: number
  color?: string
  outlineColor?: string
  outlineWidth?: number
  position?: [number, number, number]
  maxWidth?: number
  textAlign?: "left" | "center" | "right"
  opacity?: number
  fillOpacity?: number
}

/** Canvas raster height in pixels; the sprite scales it back to fontSize world units. */
const RASTER_HEIGHT_PX = 128
/** Ratio of stroke width to raster height that reads as the drei outlineWidth world-unit scale. */
const OUTLINE_WIDTH_TO_RASTER_RATIO = 48
/** Pixels of padding around the text so the outline never clips at the canvas edge. */
const RASTER_PADDING_PX = 24
/** Leading between wrapped lines, as a fraction of the raster height. */
const LINE_HEIGHT_RATIO = 1.25

const SpriteLabel = ({
  children,
  fontSize = 0.16,
  color = "#ffffff",
  outlineColor = "#000000",
  outlineWidth = 0,
  position,
  maxWidth,
  textAlign = "center",
  opacity = 1,
  fillOpacity = 1,
}: SpriteLabelProps) => {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d")
    const text = children ?? ""

    if (ctx) {
      const fontPx = RASTER_HEIGHT_PX
      ctx.font = `bold ${fontPx}px sans-serif`
      ctx.textAlign = textAlign === "left" ? "left" : textAlign === "right" ? "right" : "center"
      ctx.textBaseline = "middle"

      // Wrap to maxWidth world units: one raster line per wrapped row.
      const maxWidthPx = maxWidth ? (maxWidth / fontSize) * fontPx : Infinity
      const words = text.split(/\s+/)
      const lines: string[] = []
      let current = ""
      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word
        if (ctx.measureText(candidate).width > maxWidthPx && current) {
          lines.push(current)
          current = word
        } else {
          current = candidate
        }
      }
      if (current) lines.push(current)

      const lineHeight = fontPx * LINE_HEIGHT_RATIO
      const widest = lines.reduce((acc, line) => Math.max(acc, ctx.measureText(line).width), 0)
      canvas.width = Math.ceil(widest + RASTER_PADDING_PX * 2)
      canvas.height = Math.ceil(lineHeight * lines.length + RASTER_PADDING_PX * 2)

      // The canvas resize resets the context state, so font and alignment
      // are re-set after sizing (the same state the pre-size pass set).
      ctx.font = `bold ${fontPx}px sans-serif`
      ctx.textAlign = textAlign === "left" ? "left" : textAlign === "right" ? "right" : "center"
      ctx.textBaseline = "middle"

      if (outlineWidth > 0) {
        ctx.strokeStyle = outlineColor
        ctx.lineWidth = Math.max(1, (outlineWidth / fontSize) * OUTLINE_WIDTH_TO_RASTER_RATIO)
        ctx.lineJoin = "round"
        lines.forEach((line, i) => {
          const y = RASTER_PADDING_PX + lineHeight * i + lineHeight / 2
          ctx.strokeText(line, canvas.width / 2, y)
        })
      }

      ctx.fillStyle = color
      lines.forEach((line, i) => {
        const y = RASTER_PADDING_PX + lineHeight * i + lineHeight / 2
        ctx.fillText(line, canvas.width / 2, y)
      })
    }

    const tex = new CanvasTexture(canvas)
    tex.colorSpace = SRGBColorSpace
    return tex
  }, [children, color, outlineColor, outlineWidth, fontSize, maxWidth, textAlign])

  // Sprite scale: keep the raster's aspect ratio, height = fontSize world
  // units per line so the label reads at the same size troika did.
  const aspect = texture.image ? texture.image.width / texture.image.height : 1
  const spriteHeight = fontSize * (texture.image ? texture.image.height / RASTER_HEIGHT_PX : 1)

  return (
    <sprite position={position} scale={[spriteHeight * aspect, spriteHeight, 1]}>
      <spriteMaterial
        map={texture}
        transparent
        opacity={opacity * fillOpacity}
        depthWrite={false}
      />
    </sprite>
  )
}

export default SpriteLabel
