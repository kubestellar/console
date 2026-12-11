- The PayloadCard priority menu's portalled backdrop and menu used arbitrary
  `z-[9998]`/`z-[9999]` values, against the tailwind z-index scale's own rule
  ("use these instead of arbitrary z-[N] values on fixed/sticky elements").
  Both now use the semantic `z-critical` layer (600), which is the documented
  layer for stacked-on-modal elements and still sits above the `z-modal` (400)
  MissionControlDialog the card renders inside. A regression test pins the
  menu to `z-critical` and fails on any arbitrary `z-[N]` value returning.
