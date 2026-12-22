import { App } from './game/app';
const app = new App(document.getElementById('stage')!, document.getElementById('ui')!);
(window as any).__app = app;
void app.start();
