// A two-way channel between the two players' phones.

export interface LinkState {
  up: boolean;
  text: string;
}

export interface Link {
  onMessage: (message: any) => void;
  onState: (state: LinkState) => void;
  /** qos 0 asks for the quickest road: for sound, where a late one is no use. */
  send(message: object, options?: { qos?: 0 | 1; retained?: boolean }): void;
  close(): void;
}
