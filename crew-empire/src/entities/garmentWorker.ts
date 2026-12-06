// Hintergrund-Thread: näht Kleidung (Garments.ts), damit der Hauptthread flüssig bleibt.
import { buildGarmentArrays, type BottomKind, type GarmentInput, type TopKind } from './Garments';

type Msg =
  | { type: 'input'; body: string; input: GarmentInput }
  | { type: 'build'; key: string; body: string; top: TopKind; short: boolean; bottom: BottomKind };

const inputs = new Map<string, GarmentInput>();
const ctx = self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void; onmessage: (e: MessageEvent<Msg>) => void };

ctx.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'input') {
    inputs.set(m.body, m.input);
    return;
  }
  const inp = inputs.get(m.body);
  if (!inp) return;
  const a = buildGarmentArrays(inp, m.top, m.short, m.bottom);
  ctx.postMessage({ key: m.key, a }, [a.pos.buffer, a.nor.buffer, a.si.buffer, a.sw.buffer, a.rest.buffer, a.band.buffer, a.index.buffer]);
};
