interface FornaPlot {
  addRNA(structure: string, options: { sequence: string; name?: string }): void;
  setSize(): void;
}

interface FornaLibrary {
  FornaContainer: new (selector: string, options?: Record<string, unknown>) => FornaPlot;
}

interface Window {
  fornac?: FornaLibrary;
}
