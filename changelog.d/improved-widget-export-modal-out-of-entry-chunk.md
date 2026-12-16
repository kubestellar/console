- Stopped the desktop-widget export modal's code (the modal content tree plus
  lib/widgets' registry and code-generator template stack, ~21 modules) from
  loading in the app-routes entry chunk on every page: the dashboard modals
  container, the Console Studio "widgets" section and the settings widget
  section now lazy-load the modal the way the card toolbar menu already did,
  so it is fetched only when a user opens an export dialog.
