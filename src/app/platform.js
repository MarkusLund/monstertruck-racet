// Setter sammen delene som er egne for appen. Innholdet ligger i filene den henter fra.
import { connect } from './connect.js';
import { gfxFor, watchGfx } from './gfx.js';
import { app, NativePads } from './native.js';
import { createAppScreen } from './screen.js';

export const createPlatform = (params) => ({
  role: params.get('role') === 'client' ? 'client' : 'host',
  keyboard: false,
  bridge: new NativePads(),
  ownViews: true, // spillere med egen skjerm får ikke en rute her
  gfx: gfxFor(window.__device),
  watchGfx: (apply) => watchGfx(app, apply, window.__device),
  savedGame: () => window.__saved ?? null, // kopien Swift har av fremgangen, i tilfelle localStorage er tømt
  saveGame: (text) => app.post('save', { text }),
  connect: (role, handlers, pid) => connect(params, role, handlers, pid),
  ...createAppScreen(), // touch, overlay, mount, update, stage, haptic, hostJoin og clientJoin
});
