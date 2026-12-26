import { analyzePortraits } from './anime-faces.js';

self.onmessage = async ({ data }) => {
    try {
        self.postMessage(await analyzePortraits(data));
    } catch {
        self.postMessage(null);
    }
};
