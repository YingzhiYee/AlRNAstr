interface FornaPlot {
  addRNA(structure: string, options: { sequence: string; name?: string }): void;
  setSize(): void;
  centerView(): void;
  force: { stop(): void };
  zoomer: { scale(value: number): void; translate(value: [number, number]): void };
}

interface FornaLibrary {
  FornaContainer: new (selector: string, options?: Record<string, unknown>) => FornaPlot;
}

interface Window {
  fornac?: FornaLibrary;
}
