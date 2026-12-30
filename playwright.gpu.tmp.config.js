import base from './playwright.config.js';
export default { ...base, use: { ...base.use, launchOptions: { args: [...base.use.launchOptions.args, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } } };
