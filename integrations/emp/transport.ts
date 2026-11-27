export interface LocalServiceApi {
  open(service: "emp"): Promise<string>;
  send(channel: string, message: unknown): Promise<unknown>;
  close(channel: string): Promise<unknown>;
  onMessage(channel: string, callback: (message: unknown) => void): () => void;
  onClose(channel: string, callback: (reason?: string) => void): () => void;
}

export async function openEmpTransport(api: LocalServiceApi) {
  const channel = await api.open("emp");
  const messages = new Set<(message: unknown) => void>();
  const closes = new Set<(info: { reason?: string }) => void>();
  let closed = false;
  let closeReason: string | undefined;
  const dispose = () => {
    detachMessage(); detachClose(); messages.clear(); closes.clear();
    void api.close(channel).catch(() => {});
  };
  const finish = (reason?: string) => {
    if (closed) return;
    closed = true; closeReason = reason;
    for (const callback of closes) callback({ reason });
    dispose();
  };
  const detachMessage = api.onMessage(channel, message => { if (!closed) for (const callback of messages) callback(message); });
  const detachClose = api.onClose(channel, finish);
  let sending = Promise.resolve();
  return {
    send(message: unknown) {
      if (closed) throw new Error("EMP connection is closed.");
      sending = sending.then(async () => { if (!closed) await api.send(channel, message); }).catch(error => finish(error instanceof Error ? error.message : "EMP disconnected."));
    },
    onMessage(callback: (message: unknown) => void) { messages.add(callback); return () => { messages.delete(callback); }; },
    onClose(callback: (info: { reason?: string }) => void) {
      if (closed) queueMicrotask(() => callback({ reason: closeReason }));
      else closes.add(callback);
      return () => { closes.delete(callback); };
    },
    close() { finish("EMP window closed."); },
  };
}
