self.onmessage = async ({ data }) => {
    try {
        if (data.type === 'siteIcon') {
            const { fetchSiteIcon } = await import('../icons/icons.js');
            self.postMessage({ icon: await fetchSiteIcon(data.key) });
        } else if (data.type === 'portrait') {
            const { analyzeImage } = await import('../personalization/face-worker.js');
            self.postMessage(await analyzeImage(data.blob));
        } else self.postMessage(null);
    } catch {
        self.postMessage(null);
    }
};
