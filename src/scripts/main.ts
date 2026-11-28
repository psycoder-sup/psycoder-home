import { mountTabs } from './tabs';
import { mountYunseul } from './yunseul';

const shelf = document.querySelector<HTMLElement>('.shelf');
if (shelf) mountTabs(shelf);

const canvas = document.querySelector<HTMLCanvasElement>('#yunseul');
if (canvas) mountYunseul(canvas, document.querySelector('#readout'));
