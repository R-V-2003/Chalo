// Centralized backend feature flags for Chalo Shuttle Prototype
// Future public transport modes (BRTS, Metro) stay cleanly gated behind MULTIMODAL_TRANSIT.

const FEATURES = {
  APP_EDITION: 'live',
  MULTIMODAL_TRANSIT: process.env.FEATURE_MULTIMODAL === 'true',
  PUBLIC_TRANSPORT_MODES: process.env.FEATURE_MULTIMODAL === 'true' ? ['brts', 'metro'] : [],
  PERSIST_USER_ACCOUNTS: false,
  EPHEMERAL_REALTIME: true,
  BHAYA_AI: true,
};

module.exports = { FEATURES };
