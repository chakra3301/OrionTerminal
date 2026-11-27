import { useEffect, useRef, useState } from "react";
import { ulid } from "ulid";
import {
  changeFollowUpState, deleteFollowUp, readFollowUp, saveFollowUp,
  type FollowUpMessage, type FollowUpSurface, type SavedFollowUp,
} from "./agentFollowUpStorage";

type Options = {
  surface: FollowUpSurface;
  ownerId?: string | null;
  scope: string;
  waiting: boolean;
  ready: boolean;
  visible?: boolean;
  previousFailed?: boolean;
  prepare?: () => Promise<void>;
  send: (message: FollowUpMessage) => Promise<boolean>;
  restore: (message: FollowUpMessage, sameScope: boolean) => void;
};

const dispatches = new Set<string>();
const dispatchFinished = new EventTarget();

export function useAgentFollowUp(options: Options) {
  const { surface, ownerId, scope, waiting, ready, visible = true, previousFailed } = options;
  const key = visible && ownerId ? JSON.stringify([surface, ownerId]) : "";
  const current = useRef({ options, key });
  current.current = { options, key };
  const [data, setData] = useState<{ key: string; item: SavedFollowUp | null }>();
  const [problem, setProblem] = useState<{ key: string; message: string }>();
  const [working, setWorking] = useState(false);
  const [reload, setReload] = useState(0);
  const automatic = useRef<string | null>(null);
  const interrupted = useRef(0);
  const operating = useRef(false);
  const mounted = useRef(false);
  const [automaticId, setAutomaticId] = useState<string | null>(null);

  const item = data?.key === key ? data.item : undefined;
  const error = problem?.key === key ? problem.message : undefined;
  const matching = !!item && item.scope === scope;
  const live = !!item && dispatches.has(item.id);

  const hold = () => {
    interrupted.current++;
    automatic.current = null;
    setAutomaticId(null);
  };
  const start = () => {
    if (operating.current) return false;
    operating.current = true;
    setWorking(true);
    setProblem(undefined);
    return true;
  };
  const finish = () => {
    operating.current = false;
    setWorking(false);
  };
  const saveProblem = (message: string) => setProblem({ key, message });
  const stillHere = () => mounted.current && current.current.key === key && current.current.options.scope === scope;
  const refresh = () => {
    setProblem(undefined);
    setReload(count => count + 1);
  };

  useEffect(() => {
    if (!key || !ownerId) return;
    let active = true;
    setData(undefined);
    void readFollowUp({ surface, ownerId }).then(value => {
      if (active) setData({ key, item: value });
    }).catch(() => {
      if (active) saveProblem("Couldn’t load the saved follow-up.");
    });
    return () => { active = false; };
  }, [key, ownerId, surface, reload]);

  useEffect(() => {
    if (!key) return;
    const sync = (event: Event) => {
      const change = (event as CustomEvent<{ key: string; source: object }>).detail;
      if (change.key === key && change.source !== current && !operating.current) {
        setReload(count => count + 1);
      }
    };
    dispatchFinished.addEventListener("settled", sync);
    return () => dispatchFinished.removeEventListener("settled", sync);
  }, [key]);

  useEffect(() => {
    setAutomaticId(null);
    return () => { interrupted.current++; automatic.current = null; };
  }, [key, scope]);
  useEffect(() => {
    if (previousFailed) hold();
  }, [previousFailed]);

  // If the issuing view goes away during a database write, its queued message
  // remains available for review when the owner is reopened.
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function enqueue(message: FollowUpMessage): Promise<boolean> {
    if (!key || !ownerId || !waiting || item !== null || !start()) return false;
    const generation = interrupted.current;
    const next: SavedFollowUp = { surface, ownerId, scope, message, id: ulid(), state: "queued" };
    try {
      await options.prepare?.();
      if (!await saveFollowUp(next)) {
        refresh();
        return false;
      }
      if (!stillHere()) return false;
      setData({ key, item: next });
      if (generation === interrupted.current) {
        automatic.current = next.id;
        setAutomaticId(next.id);
      }
      return true;
    } catch {
      if (stillHere()) saveProblem("Couldn’t save the follow-up. Your message is still in the composer.");
      return false;
    } finally {
      finish();
    }
  }

  async function submit(next: SavedFollowUp, auto: boolean) {
    if (dispatches.has(next.id) || !start()) return;
    const sending = { ...next, state: "sending" as const };
    dispatches.add(next.id);
    try {
      if (!await changeFollowUpState(next, "sending")) {
        if (stillHere()) refresh();
        return;
      }
      const latest = current.current.options;
      if (!stillHere() || !latest.ready || latest.waiting
          || (auto && (automatic.current !== next.id || latest.previousFailed))) {
        await changeFollowUpState(sending, "queued");
        return;
      }
      hold();
      setData({ key, item: sending });
      if (await latest.send(next.message)) {
        await deleteFollowUp(sending);
        if (mounted.current && current.current.key === key) setData({ key, item: null });
      }
    } catch {
      if (stillHere()) {
        refresh();
        saveProblem("Couldn’t confirm the follow-up. Check this conversation before sending again.");
      }
    } finally {
      dispatches.delete(next.id);
      dispatchFinished.dispatchEvent(new CustomEvent("settled", { detail: { key, source: current } }));
      finish();
    }
  }

  const canSend = !!item && item.state === "queued" && matching && !waiting && ready && !working && !live;
  useEffect(() => {
    if (item && canSend && !previousFailed && automatic.current === item.id) void submit(item, true);
  }, [item, canSend, previousFailed]);

  async function remove(edit: boolean): Promise<boolean> {
    if (item === null) return true;
    if (!item || dispatches.has(item.id) || !start()) return false;
    try {
      if (!await deleteFollowUp(item)) {
        if (stillHere()) refresh();
        return false;
      }
      if (edit && !stillHere()) {
        await saveFollowUp(item);
        if (current.current.key === key) refresh();
        return false;
      }
      hold();
      if (mounted.current && current.current.key === key) setData({ key, item: null });
      if (edit) current.current.options.restore(item.message, matching);
      return stillHere();
    } catch {
      if (stillHere()) saveProblem("Couldn’t update the saved follow-up.");
      return false;
    } finally {
      finish();
    }
  }

  return {
    item,
    error,
    working: working || live,
    canQueue: !!key && waiting && item === null && !working,
    canSend,
    matching,
    automatic: !!item && item.id === automaticId && automatic.current === item.id,
    enqueue,
    hold,
    retry: refresh,
    edit: () => remove(true),
    discard: () => remove(false),
    send: () => { if (item && canSend) void submit(item, false); },
  };
}
