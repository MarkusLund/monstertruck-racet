// Inngangen til Apple TV-appen. browser.js må komme først: den lager window og document.
import './browser.js';
import './kernels.js';
import { start } from '../main.js';
import { createPlatform } from './platform.js';

start(createPlatform(), new URLSearchParams(location.search));
