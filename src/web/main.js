// Inngangen til nettutgaven.
import { start } from '../main.js';
import { createPlatform } from './platform.js';

const params = new URLSearchParams(location.search);
start(createPlatform(params), params);
