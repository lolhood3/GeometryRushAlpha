import '@fontsource-variable/unbounded/wght.css';
import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import './ui/styles/base.css';
import './ui/styles/components.css';
import './ui/styles/screens.css';
import './ui/styles/hud.css';
import './ui/styles/settings.css';
import './ui/styles/records.css';
import { render } from 'preact';
// Imported first: the orientation gate must see input before the app does.
import { RotateGate } from './ui/components/rotate.tsx';
import { App } from './ui/app.tsx';
import { startApp } from './ui/pwa.ts';

// `?listen` in the address: the listening room in place of the game. Every soundtrack by itself, for a person to hear.
if (new URLSearchParams(location.search).has('listen')) {
  // The orientation gate still stands: on a phone held upright it holds input back, and must be seen to.
  render(<RotateGate />, document.getElementById('gate') as HTMLElement);
  void import('./listen/listen.ts').then((m) => m.startListening());
} else if (new URLSearchParams(location.search).has('look')) {
  // `?look` in the address: the look room in place of the game. The places of 3.0, to be looked at and measured on the device in hand.
  render(<RotateGate />, document.getElementById('gate') as HTMLElement);
  void import('./look/look.ts').then((m) => m.startLook());
} else {
  const canvas = document.getElementById('stage') as HTMLCanvasElement;
  const root = document.getElementById('ui') as HTMLElement;
  render(<App canvas={canvas} />, root);
  render(<RotateGate />, document.getElementById('gate') as HTMLElement);
  startApp();
}
