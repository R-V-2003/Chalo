// Frontend feature flags mirroring backend prototype scope
export const FEATURES = {
  MULTIMODAL_TRANSIT: false,      // Disabled in Shuttle Prototype; enables BRTS/Metro options later
  LOCAL_ONLY_ACCOUNTS: true,      // Profiles stay strictly in localStorage
  EPHEMERAL_REALTIME: true,       // Live GPS + wait requests via stateless WS/BroadcastChannel rooms
  BHAYA_AI: true,                 // Grounded Bhaya assistant with 3 preference modes
  DEMO_SIMULATED_SHUTTLES: true,  // Fallback demo shuttles when no live peer driver is broadcasting
};
