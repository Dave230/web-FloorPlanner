import { optimizeLayout } from './optimizer.js';

self.onmessage = ({ data }) => {
  try { self.postMessage(optimizeLayout(data)); }
  catch { self.postMessage({ message: 'Nie udało się porównać układów dla tej geometrii.' }); }
};
