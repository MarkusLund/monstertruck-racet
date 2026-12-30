// Inngangen til iPhone/iPad-appen (i en vanlig nettleser under utvikling: ?app). Alt lastes for seg, så en telefon som
// bare er kontroller (?role=pad&join=ID&code=KODE) slipper three.js og simuleringen.
import './app.css';

const params = new URLSearchParams(location.search);
if (params.get('role') === 'pad') import('./pad.js').then(({ start }) => start(params));
else Promise.all([import('./platform.js'), import('../main.js')]).then(([{ createPlatform }, { start }]) => start(createPlatform(params), params));
