// Frontend feature flags for CHALO Live Real-Data Edition (main branch)
export const FEATURES = {
  APP_EDITION: 'live',            // Zero pre-seeded corridors or simulated drivers
  MULTIMODAL_TRANSIT: false,      // Disabled in Shuttle Prototype; enables BRTS/Metro options later
  LOCAL_ONLY_ACCOUNTS: true,      // Profiles stay strictly in localStorage
  EPHEMERAL_REALTIME: true,       // Live GPS + wait requests via stateless WS/BroadcastChannel rooms
  BHAYA_AI: true,                 // Grounded Vyara assistant with 3 preference modes
};
