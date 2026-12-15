- Replaced the login globe's drei `<Text>` labels (NetworkGlobe's
  title/subtitle and Cluster's name/description) with a new
  canvas-texture sprite label component
  (`web/src/components/animations/globe/SpriteLabel.tsx`):
  `@react-three/drei`'s Text import pulls the whole troika text stack
  (troika-three-text, troika-three-utils, troika-worker-utils,
  webgl-sdf-generator, bidi-js) into the lazy `animation-globe`
  chunk, which the Auto-QA bundle audit measures at 1.1 MB (issue
  #25883). The sprite draws the same strings with a 2-D canvas into a
  `THREE.Sprite`, keeps the outline and maxWidth wrapping the call
  sites used, and ships zero extra vendor code.
