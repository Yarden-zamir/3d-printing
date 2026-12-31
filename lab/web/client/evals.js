import { fill, html } from './ui.js';
export async function list(main) { fill(main, html`<div class="wrap page"><h1>Evaluations</h1></div>`); }
export const one = list;
