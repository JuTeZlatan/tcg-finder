// Photos de boosters et de coffrets (JPEG sur fond blanc) : posées sur une case claire dans les deux thèmes et
// « multipliées » avec elle, le rectangle blanc disparaît. Logos et symboles (PNG, SVG) : pas concernés.
export const isProductPhoto = (uri) => /\.jpe?g(\?|$)/i.test(String(uri || ''));
export const PHOTO_TILE = { backgroundColor: '#F1F1F4', isolation: 'isolate' };
export const PHOTO_BLEND = { mixBlendMode: 'multiply' };
