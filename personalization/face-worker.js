import { analyzePortraits } from './anime-faces.js';

async function segment(image, analysis) {
    return (await import('./saliency.js')).segment(image, undefined, analysis);
}

self.onmessage = async ({ data }) => {
    try {
        self.postMessage(await analyzePortraits(data, segment));
    } catch {
        self.postMessage(null);
    }
};
