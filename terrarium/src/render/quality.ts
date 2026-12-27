export interface Quality { name: string; pixel: number; msaa: number; ao: boolean; aoSamples: number; aoScale: number; dofTaps: number; shadow: number; shadowTaps: number; moss: number; debris: number; lod: number; aniso: number; /** frames between shadow refreshes */ shadowEvery: number }
export type QualityId = 'low' | 'medium' | 'high' | 'ultra';
export const QUALITY: Record<QualityId, Quality> = {
  low: { name: 'Low', pixel: 1, msaa: 0, ao: false, aoSamples: 0, aoScale: 0.5, dofTaps: 0, shadow: 1024, shadowTaps: 6, moss: 0.4, debris: 0.4, lod: 0.55, aniso: 2, shadowEvery: 3 },
  medium: { name: 'Medium', pixel: 1.35, msaa: 2, ao: true, aoSamples: 8, aoScale: 0.5, dofTaps: 16, shadow: 1536, shadowTaps: 9, moss: 0.7, debris: 0.7, lod: 0.8, aniso: 4, shadowEvery: 2 },
  high: { name: 'High', pixel: 1.8, msaa: 4, ao: true, aoSamples: 12, aoScale: 0.5, dofTaps: 26, shadow: 2048, shadowTaps: 14, moss: 1, debris: 1, lod: 1, aniso: 8, shadowEvery: 1 },
  ultra: { name: 'Ultra', pixel: 2.5, msaa: 4, ao: true, aoSamples: 20, aoScale: 0.75, dofTaps: 44, shadow: 4096, shadowTaps: 24, moss: 1.35, debris: 1.3, lod: 1.5, aniso: 16, shadowEvery: 1 },
};
/** The name the browser gives the graphics chip, if it tells. */
function chip(): string { try { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return ''; const e = g.getExtension('WEBGL_debug_renderer_info'), n = String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)); g.getExtension('WEBGL_lose_context')?.loseContext(); return n; } catch { return ''; } }
/** True when there is no graphics chip behind the page and the processor paints every pixel. */
export const drawnBySoftware = () => /swiftshader|llvmpipe|softpipe|basic render|software/i.test(chip());
/** A cautious first guess; the governor takes it from there. */
export function guessQuality(): QualityId {
  const name = chip(), mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 4, cores = navigator.hardwareConcurrency ?? 4, touch = matchMedia('(pointer: coarse)').matches; if (/swiftshader|llvmpipe|softpipe|basic render|software/i.test(name)) return 'low';
  if (touch) return mem >= 4 && cores >= 6 ? 'medium' : 'low'; return /nvidia|geforce|rtx|radeon (rx|pro)|apple m\d/i.test(name) ? 'high' : cores >= 4 ? 'medium' : 'low';
}
