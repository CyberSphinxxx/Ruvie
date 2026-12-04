export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export type EqPresetId = 'flat' | 'cinema' | 'voice' | 'night' | 'bass';

export const EQ_PRESETS: Record<EqPresetId, { label: string; gains: number[] }> = {
  flat: { label: 'Flat (Default)', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  cinema: { label: 'Cinema', gains: [4, 3, 2, 0, -1, 0, 2, 3, 4, 3] },
  voice: { label: 'Voice clarity', gains: [-4, -3, -1, 2, 4, 5, 4, 2, 0, -2] },
  night: { label: 'Late night', gains: [-3, -2, 0, 3, 4, 4, 2, 0, -2, -3] },
  bass: { label: 'Warm bass', gains: [6, 5, 4, 2, 0, 0, 0, 1, 2, 2] },
};

export interface PlayerAudioProcessingState {
  gainPct: number; // 100..200
  normalize: boolean;
  delayMs: number; // 0..500
  eqPreset: EqPresetId | 'custom';
  eqGains: number[]; // length 10, -12..12 dB
}

export const DEFAULT_AUDIO_PROCESSING: PlayerAudioProcessingState = {
  gainPct: 100,
  normalize: false,
  delayMs: 0,
  eqPreset: 'flat',
  eqGains: [...EQ_PRESETS.flat.gains],
};

interface AudioGraph {
  ctx: AudioContext;
  gain: GainNode;
  compressor: DynamicsCompressorNode;
  filters: BiquadFilterNode[];
  delay: DelayNode;
}

const elementGraphs = new WeakMap<HTMLMediaElement, AudioGraph>();

function isDefaultProcessing(state: PlayerAudioProcessingState): boolean {
  return (
    state.gainPct === 100 &&
    !state.normalize &&
    state.delayMs === 0 &&
    state.eqGains.every((g) => Math.abs(g) < 0.05)
  );
}

function getOrCreateGraph(video: HTMLMediaElement): AudioGraph | null {
  const existing = elementGraphs.get(video);
  if (existing) return existing;

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;
  if (!AudioCtx) return null;

  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(video);
    const compressor = ctx.createDynamicsCompressor();
    const delay = ctx.createDelay(1.0);
    const gain = ctx.createGain();

    const filters = EQ_FREQUENCIES.map((freq, idx) => {
      const f = ctx!.createBiquadFilter();
      f.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = freq;
      f.Q.value = 1.1;
      f.gain.value = 0;
      return f;
    });

    let node: AudioNode = source;
    node.connect(delay);
    node = delay;
    for (const f of filters) {
      node.connect(f);
      node = f;
    }
    node.connect(compressor);
    compressor.connect(gain);
    gain.connect(ctx.destination);

    const graph: AudioGraph = { ctx, gain, compressor, filters, delay };
    elementGraphs.set(video, graph);
    return graph;
  } catch {
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
    return null;
  }
}

function safeFinite(val: number, fallback: number): number {
  return Number.isFinite(val) ? val : fallback;
}

export function resumeAudioProcessing(video: HTMLMediaElement | null): void {
  if (!video) return;
  const graph = elementGraphs.get(video);
  if (graph && graph.ctx.state === 'suspended') {
    void graph.ctx.resume().catch(() => {});
  }
}

export function applyAudioProcessing(
  video: HTMLMediaElement | null,
  state: PlayerAudioProcessingState,
): void {
  if (!video) return;
  const existing = elementGraphs.get(video);
  if (!existing && isDefaultProcessing(state)) {
    return; // Stay zero-overhead until user enables gain/EQ/compression/delay
  }

  const graph = getOrCreateGraph(video);
  if (!graph) return;

  if (graph.ctx.state === 'suspended') {
    void graph.ctx.resume().catch(() => {});
  }

  const now = graph.ctx.currentTime;
  const gainFactor = Math.max(0, Math.min(2, safeFinite(state.gainPct, 100) / 100));
  const delaySec = Math.max(0, Math.min(0.5, safeFinite(state.delayMs, 0) / 1000));
  graph.gain.gain.setTargetAtTime(gainFactor, now, 0.02);
  graph.delay.delayTime.setTargetAtTime(delaySec, now, 0.02);

  if (state.normalize) {
    graph.compressor.threshold.setTargetAtTime(-26, now, 0.02);
    graph.compressor.knee.setTargetAtTime(24, now, 0.02);
    graph.compressor.ratio.setTargetAtTime(8, now, 0.02);
    graph.compressor.attack.setTargetAtTime(0.003, now, 0.02);
    graph.compressor.release.setTargetAtTime(0.25, now, 0.02);
  } else {
    graph.compressor.threshold.setTargetAtTime(0, now, 0.02);
    graph.compressor.ratio.setTargetAtTime(1, now, 0.02);
  }

  graph.filters.forEach((f, idx) => {
    const val = safeFinite(state.eqGains[idx] ?? 0, 0);
    f.gain.setTargetAtTime(Math.max(-12, Math.min(12, val)), now, 0.02);
  });
}

export function disposeAudioProcessing(video: HTMLMediaElement | null): void {
  if (!video) return;
  const graph = elementGraphs.get(video);
  if (!graph) return;
  elementGraphs.delete(video);
  try {
    graph.delay.disconnect();
    graph.filters.forEach((f) => f.disconnect());
    graph.compressor.disconnect();
    graph.gain.disconnect();
  } catch {
    // Ignore disconnect errors on already-torn-down nodes
  }
  if (graph.ctx.state !== 'closed') {
    void graph.ctx.close().catch(() => {});
  }
}
