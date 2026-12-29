export function gapTarget(cells, x, y) {
    let previous;
    for (const cell of cells) {
        const { top, bottom, left, right } = cell.rect;
        if (y < top) {
            if (previous && y <= previous.rect.bottom) return { cell: previous, after: true };
            return { cell, after: false };
        }
        if (y <= bottom && x < (left + right) / 2) return { cell, after: false };
        previous = cell;
    }
    return null;
}
