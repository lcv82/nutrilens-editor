// The help page, rendered from strings.js.
import { S } from '../strings.js';
import { h, LOGO_SVG } from './dom.js';

document.title = `NutriLens · ${S.help}`;
document.getElementById('logo').innerHTML = LOGO_SVG;
document.getElementById('tagline').textContent = S.tagline;
document.getElementById('back-link').textContent = S.backToEditor;
document.getElementById('app').append(
  h('section', { class: 'card' },
    h('h1', { style: 'font-size:30px' }, S.helpPage.title),
    S.helpPage.sections.map((s) => [h('h2', {}, s.heading), s.paragraphs.map((p) => h('p', {}, p))]),
    h('h2', {}, S.csv.title),
    h('p', {}, S.csv.intro),
    h('pre', {}, S.csv.header.join(';') + '\n1;Pequeno-almoço;Flocos de aveia finos;40\n1;Almoço;Frango, peito sem pele, cozinhado;150\n1;Ceia;Maçã, polpa e casca, crua;150'),
    h('h2', {}, S.export.sendTitle),
    h('ol', {}, S.export.sendSteps.map((step) => h('li', {}, step))),
    h('p', { class: 'attribution' }, S.panel.attribution)));
