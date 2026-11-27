export type LocalServiceEvent = { channel: string; type: "message" | "closed"; message?: unknown; reason?: string };
type Broker = {
  pluginLocalServiceOpen(plugin: string, service: string, receive: (event: LocalServiceEvent) => void): Promise<string>;
  pluginLocalServiceSend(plugin: string, channel: string, message: unknown): Promise<void>;
  pluginLocalServiceClose(plugin: string, channel: string): Promise<void>;
};

type EmpNavigation = (threadId: string) => boolean;
const empNavigators = new Set<EmpNavigation>();
let empOpen: { threadId: string; complete: (error?: Error) => void } | undefined;

function deliverEmpThread() {
  if (!empOpen) return;
  for (const navigate of empNavigators) {
    if (navigate(empOpen.threadId)) {
      empOpen.complete();
      return;
    }
  }
}

export function navigateEmpThread(threadId: string): Promise<void> {
  if (!/^[\w:/.-]{1,256}$/.test(threadId)) return Promise.reject(new Error("The EMP thread ID is invalid."));
  empOpen?.complete(new Error("A different EMP thread was selected."));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => complete(new Error("EMP did not connect. Open EMP and reconnect to its local service.")), 10_000);
    const complete = (error?: Error) => {
      clearTimeout(timer);
      empOpen = undefined;
      if (error) reject(error);
      else resolve();
    };
    empOpen = { threadId, complete };
    deliverEmpThread();
  });
}

/** One frame owns its channels, including opens that finish after that frame is gone. */
export class LocalServiceSession {
  private channels = new Set<string>();
  private empUiChannel?: string;
  private disposed = false;
  constructor(private plugin: string, private broker: Broker, private active: () => boolean,
    private publish: (event: LocalServiceEvent) => void, private visible = false) {
    if (this.visible && plugin === "com.orion.emp") empNavigators.add(this.navigate);
  }
  private navigate: EmpNavigation = threadId => {
    if (this.disposed || !this.active() || !this.empUiChannel || !this.channels.has(this.empUiChannel)) return false;
    // EMP already handles this notification. It only changes the selected thread in this frame.
    this.publish({ channel: this.empUiChannel, type: "message",
      message: { jsonrpc: "2.0", method: "ui.openThread", params: { threadId } } });
    return true;
  };
  private close(channel: string): void { void this.broker.pluginLocalServiceClose(this.plugin, channel).catch(() => {}); }
  async call(method: string, params: unknown): Promise<unknown> {
    if (this.disposed || !this.active()) throw new Error("Plugin frame is no longer active.");
    const input = params as { service?: unknown; channel?: unknown; message?: unknown } | null;
    if (method === "localService.open") {
      if (input?.service !== "emp") throw new Error("Unknown local service.");
      const channel = await this.broker.pluginLocalServiceOpen(this.plugin, "emp", event => {
        if (this.disposed || !this.active()) return;
        // Native authentication can finish before open() returns. Only native-bound events reach this callback.
        this.publish(event);
        if (event.type === "closed") this.channels.delete(event.channel);
      });
      if (this.disposed || !this.active()) { this.close(channel); throw new Error("Plugin frame closed while connecting."); }
      this.channels.add(channel);
      return channel;
    }
    const channel = input?.channel;
    if (typeof channel !== "string" || !this.channels.has(channel)) throw new Error("EMP channel does not belong to this frame.");
    if (method === "localService.close") { this.channels.delete(channel); return this.broker.pluginLocalServiceClose(this.plugin, channel); }
    if (method !== "localService.send") throw new Error("Unsupported local service method.");
    await this.broker.pluginLocalServiceSend(this.plugin, channel, input?.message);
    const rpc = input?.message as { method?: unknown } | null;
    if (this.visible && this.plugin === "com.orion.emp" && rpc?.method === "threads.list" && this.channels.has(channel)) {
      this.empUiChannel = channel;
      deliverEmpThread();
    }
  }
  dispose(): void {
    this.disposed = true;
    empNavigators.delete(this.navigate);
    for (const channel of this.channels) this.close(channel);
    this.channels.clear();
  }
}
