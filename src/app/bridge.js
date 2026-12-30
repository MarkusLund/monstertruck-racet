// Selve broen til Swift. For seg selv, så kontrolleren (pad.js) kan bruke den uten å laste nettet og simuleringen.
// JS sender { c: kommando, ... } til Swift, og Swift kaller window.__native(type, ...verdier).
import { SIM_VERSION } from '../sim/version.js';

const port = window.webkit?.messageHandlers?.monstertruck ?? { postMessage() {} }; // i en vanlig nettleser er det ingen i andre enden

class App {
  constructor() {
    this.handlers = new Map();
    window.__native = (type, ...args) => this.handlers.get(type)?.(...args);
    this.post('ready'); // første melding ved hver innlasting: Swift rydder etter forrige side
  }
  on(type, fn) { this.handlers.set(type, fn); }
  // Swift trenger versjonen når den leter, for å si hvilke spill vi kan bli med i.
  post(c, data = {}) { port.postMessage({ c, ...(c === 'browse' && { v: SIM_VERSION }), ...data }); }
}
export const app = new App();
