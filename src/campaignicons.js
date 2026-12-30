// Bildene kampanjeskjermene og HUD-en deler: stjernen, mynten og ett for hver løpstype.
export const icon = (d) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const star = (cls = '') => `<svg class="star ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4-5.7-3.2-5.7 3.2 1.2-6.4-4.7-4.5 6.4-.8z"/></svg>`;
export const COIN = '<i class="coin-icon"></i>';
// Løpstypene har hvert sitt bilde, for de minste leser ikke navnet. Bossen har trucken sin.
export const TYPE_ICONS = {
  race: icon('M5 21V4h14l-3.5 4.5L19 13H5'),
  coins: COIN,
  wrecks: icon('M12 2.5l2.3 5.2 5.2-2.2-2 5.3 4.5 3.2-5.5 1.2.5 5.3-4.5-3-4.5 3 .5-5.3L3 14l4.5-3.2-2-5.3 5.2 2.2z'),
  time: icon('M12 8a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM12 11.5v3.5l2.5 1.5M9.5 3h5M12 3v5M18 6.5l1.8 1.8'),
  style: icon('M2 21h11l7-6.5V21M4 13C5 6 12 3 18 6M18.5 1.5L18.8 6.5 14 8'),
};
