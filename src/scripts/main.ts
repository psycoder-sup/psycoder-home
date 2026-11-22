import { mountBloom } from './bloom';
import { loadFrames } from './frames';
import { mountTabs } from './tabs';

const shelf = document.querySelector<HTMLElement>('.shelf');
if (shelf) mountTabs(shelf);

const canvas = document.querySelector<HTMLCanvasElement>('#bloom');
if (canvas) {
  loadFrames()
    .then((frames) =>
      mountBloom(
        canvas,
        document.querySelector('#readout'),
        document.querySelector<HTMLButtonElement>('#replant'),
        frames,
      ),
    )
    .catch((err) => console.error('Could not load flower frames', err));
}
