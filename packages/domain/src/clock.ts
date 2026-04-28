export interface HlcParts {
  wallTimeMs: number;
  counter: number;
  nodeId: string;
}

export const parseHlc = (value: string): HlcParts => {
  const [wallTime, counter, nodeId] = value.split("-");
  if (!wallTime || !counter || !nodeId) {
    throw new Error(`Invalid HLC value: ${value}`);
  }

  return {
    wallTimeMs: Number(wallTime),
    counter: Number(counter),
    nodeId
  };
};

export const formatHlc = ({ wallTimeMs, counter, nodeId }: HlcParts): string =>
  `${wallTimeMs}-${counter}-${nodeId}`;

export const compareHlc = (left: string, right: string): number => {
  const a = parseHlc(left);
  const b = parseHlc(right);

  if (a.wallTimeMs !== b.wallTimeMs) {
    return a.wallTimeMs - b.wallTimeMs;
  }

  if (a.counter !== b.counter) {
    return a.counter - b.counter;
  }

  return a.nodeId.localeCompare(b.nodeId);
};

export class HybridLogicalClock {
  private state: HlcParts;

  constructor(private readonly nodeId: string, seed = Date.now()) {
    this.state = {
      wallTimeMs: seed,
      counter: 0,
      nodeId
    };
  }

  public now(): string {
    return formatHlc(this.state);
  }

  public tick(now = Date.now()): string {
    if (now > this.state.wallTimeMs) {
      this.state = { wallTimeMs: now, counter: 0, nodeId: this.nodeId };
    } else {
      this.state = {
        wallTimeMs: this.state.wallTimeMs,
        counter: this.state.counter + 1,
        nodeId: this.nodeId
      };
    }

    return this.now();
  }

  public merge(remoteValue: string, now = Date.now()): string {
    const remote = parseHlc(remoteValue);
    const maxWall = Math.max(now, this.state.wallTimeMs, remote.wallTimeMs);
    let counter = 0;

    if (maxWall === this.state.wallTimeMs && maxWall === remote.wallTimeMs) {
      counter = Math.max(this.state.counter, remote.counter) + 1;
    } else if (maxWall === this.state.wallTimeMs) {
      counter = this.state.counter + 1;
    } else if (maxWall === remote.wallTimeMs) {
      counter = remote.counter + 1;
    }

    this.state = {
      wallTimeMs: maxWall,
      counter,
      nodeId: this.nodeId
    };

    return this.now();
  }
}

