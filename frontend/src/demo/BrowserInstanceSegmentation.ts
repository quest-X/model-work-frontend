import type {Results} from '@ultralytics/yolo';
import type {SegmentationResult} from '../ai/SegmentationAPIDetector';
import {maskToPolygon} from './BrowserSam';

type Bounds = {left: number; top: number; right: number; bottom: number};
type ColorRegion = Bounds & {count: number};

function colorKey(value: string): number | null {
    const hex = /^#([\da-f]{6})$/i.exec(value);
    if (hex) return parseInt(hex[1], 16);
    const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(value);
    if (!rgb) return null;
    const channels = rgb.slice(1).map(Number);
    return channels.every(channel => channel <= 255)
        ? (channels[0] << 16) | (channels[1] << 8) | channels[2] : null;
}

function intersection(a: Bounds, b: Bounds): number {
    return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
        Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

function selectRegionColor(inside: Map<number, number>, regions: Map<number, ColorRegion>,
    bounds: Bounds, modelColor: number | null): number | null {
    if (modelColor !== null && inside.has(modelColor)) return modelColor;
    let selected: number | null = null;
    let best = -1;
    inside.forEach((count, key) => {
        const region = regions.get(key);
        if (!region || count < 3) return;
        const area = (region.right - region.left) * (region.bottom - region.top);
        const boxArea = (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
        const overlap = intersection(region, bounds);
        const score = .75 * overlap / (area + boxArea - overlap) + .25 * count / region.count;
        if (score > best) { best = score; selected = key; }
    });
    return selected;
}

/** The browser YOLO API exposes a colored RGBA mask, rather than instance polygons. */
export function browserInstancePolygons(results: Results, scaleX = 1, scaleY = 1): SegmentationResult[] {
    const {width, height, masks, boxes} = results;
    if (!width || !height || masks.length !== width * height * 4) return [];

    const regions = new Map<number, ColorRegion>();
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4;
        if (masks[offset + 3] === 0) continue;
        const key = (masks[offset] << 16) | (masks[offset + 1] << 8) | masks[offset + 2];
        const region = regions.get(key);
        if (region) {
            region.left = Math.min(region.left, x);
            region.top = Math.min(region.top, y);
            region.right = Math.max(region.right, x + 1);
            region.bottom = Math.max(region.bottom, y + 1);
            region.count++;
        } else regions.set(key, {left: x, top: y, right: x + 1, bottom: y + 1, count: 1});
    }

    return boxes.flatMap(box => {
        const bounds: Bounds = {
            left: Math.max(0, Math.floor(box.x1)), top: Math.max(0, Math.floor(box.y1)),
            right: Math.min(width, Math.ceil(box.x2)), bottom: Math.min(height, Math.ceil(box.y2)),
        };
        const cropWidth = bounds.right - bounds.left, cropHeight = bounds.bottom - bounds.top;
        if (cropWidth < 2 || cropHeight < 2) return [];

        const inside = new Map<number, number>();
        for (let y = bounds.top; y < bounds.bottom; y++) for (let x = bounds.left; x < bounds.right; x++) {
            const offset = (y * width + x) * 4;
            if (masks[offset + 3] === 0) continue;
            const key = (masks[offset] << 16) | (masks[offset + 1] << 8) | masks[offset + 2];
            inside.set(key, (inside.get(key) || 0) + 1);
        }
        const selected = selectRegionColor(inside, regions, bounds, colorKey(box.color || ''));
        if (selected === null) return [];

        const binary = new Uint8Array(cropWidth * cropHeight);
        for (let y = 0; y < cropHeight; y++) for (let x = 0; x < cropWidth; x++) {
            const offset = ((y + bounds.top) * width + x + bounds.left) * 4;
            const key = (masks[offset] << 16) | (masks[offset + 1] << 8) | masks[offset + 2];
            if (masks[offset + 3] > 0 && key === selected) binary[y * cropWidth + x] = 1;
        }
        const polygon = maskToPolygon(binary, cropWidth, cropHeight).map(([x, y]) =>
            [(x + bounds.left) * scaleX, (y + bounds.top) * scaleY] as [number, number]);
        if (polygon.length < 3) return [];
        const xs = polygon.map(point => point[0]), ys = polygon.map(point => point[1]);
        return [{info: {id: box.cls, name: box.name, confidence: box.conf},
            bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number],
            mask: polygon}];
    });
}
