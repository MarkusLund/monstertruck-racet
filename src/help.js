// «Slik spiller du»: dekker alt og åpnes med H eller en knapp med data-help="toggle". Mens den er åpen går inndataene hit
// (openPanel i lobby.js).
export class Help {
  constructor(el) {
    this.el = el;
    document.addEventListener('click', (e) => { if (e.target.closest('[data-help="toggle"]')) this.toggle(); });
    // H lukker den også. Åpningen med H står i menuKeys og i hovedmenyen.
    window.addEventListener('keydown', (e) => {
      if (!this.open || e.code !== 'KeyH' || e.repeat) return;
      e.stopPropagation();
      this.toggle(false);
    }, true);
  }

  get open() { return !this.el.classList.contains('hidden'); }

  toggle(on = !this.open) {
    if (!on && !this.open) return; // skjermen lukker den ti ganger i sekundet, og scrollTop tvinger fram ny layout
    this.el.classList.toggle('hidden', !on);
    this.el.scrollTop = 0;
  }

  nav({ dy }, confirm, back) {
    if (confirm || back) this.toggle(false);
    else if (dy) this.el.scrollBy({ top: dy * 120, behavior: 'smooth' });
  }
}
