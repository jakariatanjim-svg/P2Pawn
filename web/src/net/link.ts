// A two-way channel between the two players' phones.

export interface LinkState {
  up: boolean;
  text: string;
}

export interface Link {
  onMessage: (message: any) => void;
  onState: (state: LinkState) => void;
  send(message: object): void;
  close(): void;
}
