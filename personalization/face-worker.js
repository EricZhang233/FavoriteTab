import { analyzePortraits } from './anime-faces.js';

async function segment(image, analysis) {
    return (await import('./saliency.js')).segment(image, undefined, analysis);
}

export function analyzeImage(blob) {
    return analyzePortraits(blob, segment);
}
